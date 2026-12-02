"""HTTP API and web page for the evolving fleet. Runs on this computer; Claude is only used if a key is set."""
import json
import os
import subprocess
import sys
import threading
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'evo'))
import numpy as np  # noqa: E402
import replay  # noqa: E402
from policy import SITUATIONS, explain  # noqa: E402
from sim import KINDS, RIDERS, make_city  # noqa: E402

RUNS = Path(os.environ.get('FLEET_DATA', ROOT / 'runs'))
RUNS.mkdir(exist_ok=True)
app = FastAPI(title='Swarmforge')
app.add_middleware(GZipMiddleware, minimum_size=2000)
CITY = make_city(1)
_lock = threading.Lock()
_live = {'proc': None}


def main_run():
    f = RUNS / 'main.json'
    if not f.exists():
        raise HTTPException(404, 'No saved experiment yet. Run tools/experiment.py first.')
    return json.loads(f.read_text())


@app.get('/api/status')
def status():
    return dict(claude=bool(os.environ.get('ANTHROPIC_API_KEY')), kinds=KINDS, riders=RIDERS, live=_running())


@app.get('/api/run')
def run():
    r = main_run()
    r['tree'] = r['tree'][-1:]  # the page draws lineages from history; the full tree stays on disk
    return r


@app.get('/api/replay/{kind}')
def get_replay(kind: str):
    if kind not in KINDS:
        raise HTTPException(404, 'No such day')
    f = RUNS / f'replay-{kind}.json'
    with _lock:
        if not f.exists():
            team = main_run()['team']
            # a typical day, not a showcase: of five days, the one where the gap between the fleets is the median
            options = [replay.build(CITY, kind, team, RIDERS, seed=4242 + 97 * k) for k in range(5)]
            gaps = [o['fleets']['evolved']['score']['on_time'] - o['fleets']['textbook']['score']['on_time'] for o in options]
            pick = options[int(np.argsort(gaps)[len(gaps) // 2])]
            pick['chosen'] = dict(of=len(options), gaps=[round(100 * g, 1) for g in gaps])
            f.write_text(json.dumps(pick))
    return FileResponse(f, media_type='application/json')


class Evolve(BaseModel):
    pop: int = 24
    gens: int = 30


def _running():
    p = _live['proc']
    return p is not None and p.poll() is None


@app.post('/api/evolve')
def evolve(e: Evolve):
    if _running():
        raise HTTPException(409, 'A run is already going')
    pop, gens = max(8, min(e.pop, 60)), max(4, min(e.gens, 80))
    out = RUNS / 'live.jsonl'
    out.unlink(missing_ok=True)
    _live['proc'] = subprocess.Popen([sys.executable, str(ROOT / 'tools' / 'live.py'), str(out), str(pop), str(gens)], cwd=ROOT,
                                     stdout=subprocess.DEVNULL, stderr=open(RUNS / 'live.log', 'w'))
    return dict(ok=True, pop=pop, gens=gens)


@app.get('/api/evolve')
def evolve_progress(since: int = 0):
    out = RUNS / 'live.jsonl'
    lines = out.read_text(encoding='utf8').splitlines() if out.exists() else []
    return dict(lines=[json.loads(x) for x in lines[since:] if x.strip()], next=len(lines), running=_running())


@app.post('/api/evolve/stop')
def evolve_stop():
    p = _live['proc']
    if p is not None and p.poll() is None:
        p.terminate()
        try:
            p.wait(5)
        except subprocess.TimeoutExpired:
            p.kill()
    return dict(ok=True)


class Ask(BaseModel):
    situation: str = 'Normal'


@app.post('/api/explain')
def explain_team(a: Ask):
    """The analyst: why does this specialist behave the way it does? Claude if connected, otherwise the gene reading."""
    r = main_run()
    if a.situation not in SITUATIONS:
        raise HTTPException(404, 'No such specialist')
    genes = np.asarray(r['team'])[SITUATIONS.index(a.situation)]
    base = explain(genes)
    if not os.environ.get('ANTHROPIC_API_KEY'):
        return dict(text=' '.join(base), source='offline')
    try:
        import anthropic
        client = anthropic.Anthropic(timeout=60.0, max_retries=1)
        g = {x['name']: dict(value=round(float(v), 3), range=[x['lo'], x['hi']], means=x['about']) for x, v in zip(r['genes'], genes)}
        others = {s: dict(zip([x['name'] for x in r['genes']], np.round(np.asarray(r['team'])[i], 2).tolist())) for i, s in enumerate(SITUATIONS) if s != a.situation}
        msg = client.messages.create(model='claude-opus-5-5', max_tokens=2000, system='You explain evolved delivery-dispatch strategies to a business owner in three short, plain sentences. Compare with the other specialists where it helps. No jargon, no invented numbers.',
                                     messages=[dict(role='user', content=json.dumps(dict(specialist=a.situation, genes=g, other_specialists=others, results=r['results']['Evolved specialists']['by_kind'])))])
        return dict(text=' '.join(b.text for b in msg.content if b.type == 'text'), source='claude')
    except Exception:  # noqa: BLE001 - the offline reading is always available
        return dict(text=' '.join(base), source='offline')


@app.exception_handler(Exception)
async def oops(request, exc):
    return JSONResponse(status_code=500, content=dict(detail='Something went wrong on this computer. Try again.'))


WEB = ROOT / 'web'


@app.get('/')
def home():
    return FileResponse(WEB / 'index.html', headers={'Cache-Control': 'no-cache'})


app.mount('/', StaticFiles(directory=WEB), name='web')
