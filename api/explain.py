"""Vercel function: the analyst. Explains one evolved specialist with Claude, using ANTHROPIC_API_KEY from the
project's environment settings. It only answers about the four specialists, with a fixed prompt built here from the
saved experiment, so it cannot be used as a general Claude endpoint."""
import json
import os
from http.server import BaseHTTPRequestHandler
from pathlib import Path

RUN = Path(__file__).resolve().parent.parent / 'web' / 'data' / 'run.json'


def load_run():
    """The saved experiment: from the bundle if Vercel included it, otherwise from this site's own public copy."""
    if RUN.exists():
        return json.loads(RUN.read_text())
    import urllib.request
    host = os.environ.get('VERCEL_PROJECT_PRODUCTION_URL') or os.environ.get('VERCEL_URL')
    with urllib.request.urlopen(f'https://{host}/data/run.json', timeout=8) as r:
        return json.loads(r.read())


SYSTEM = ('You explain evolved delivery-dispatch strategies to a business owner in three short, plain sentences. '
          'Compare with the other specialists where it helps. No jargon, no invented numbers.')
_cache = {}


def answer(situation):
    try:
        run = load_run()
    except Exception:  # noqa: BLE001 - the page then shows the offline reading itself
        return 503, dict(detail='The saved experiment could not be read')
    if situation not in run['situations']:
        return 404, dict(detail='No such specialist')
    i = run['situations'].index(situation)
    offline = ' '.join(run['explain']['team'].get(situation, []))
    if not os.environ.get('ANTHROPIC_API_KEY'):
        return 200, dict(text=offline, source='offline')
    if situation in _cache:
        return 200, _cache[situation]
    try:
        import anthropic
        names = [g['name'] for g in run['genes']]
        genes = {g['name']: dict(value=round(v, 3), range=[g['lo'], g['hi']], means=g['about']) for g, v in zip(run['genes'], run['team'][i])}
        others = {s: dict(zip(names, [round(v, 2) for v in run['team'][k]])) for k, s in enumerate(run['situations']) if s != situation}
        msg = anthropic.Anthropic(timeout=25.0, max_retries=1).messages.create(
            model='claude-opus-5-5', max_tokens=600, system=SYSTEM,
            messages=[dict(role='user', content=json.dumps(dict(specialist=situation, genes=genes, other_specialists=others,
                                                                results=run['results']['Evolved specialists']['by_kind'])))])
        out = dict(text=' '.join(b.text for b in msg.content if b.type == 'text'), source='claude')
        _cache[situation] = out
        return 200, out
    except Exception:  # noqa: BLE001 - the reading of the genes is always available
        return 200, dict(text=offline, source='offline')


class handler(BaseHTTPRequestHandler):
    def do_POST(self):
        n = min(int(self.headers.get('content-length') or 0), 2000)
        try:
            body = json.loads(self.rfile.read(n) or b'{}')
        except ValueError:
            body = {}
        code, out = answer(str(body.get('situation', 'Normal'))[:40])
        data = json.dumps(out).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        self.wfile.write(data)
