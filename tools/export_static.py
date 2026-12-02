"""Writes the data the page needs as plain files, so the Watch, Evolution and Results views run on any static host
(Vercel included) without the Python server. Replays use the same typical-day rule as the server."""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'evo'))
import replay  # noqa: E402
from sim import KINDS, RIDERS, make_city  # noqa: E402

out = ROOT / 'web' / 'data'
out.mkdir(exist_ok=True)
run = json.loads((ROOT / 'runs' / 'main.json').read_text())
lean = dict(run, tree=run['tree'][-1:])
(out / 'run.json').write_text(json.dumps(lean))
city = make_city(1)
for kind in KINDS:
    options = [replay.build(city, kind, run['team'], RIDERS, seed=4242 + 97 * k) for k in range(5)]
    gaps = [o['fleets']['evolved']['score']['on_time'] - o['fleets']['textbook']['score']['on_time'] for o in options]
    pick = options[int(np.argsort(gaps)[len(gaps) // 2])]
    pick['chosen'] = dict(of=len(options), gaps=[round(100 * g, 1) for g in gaps])
    (out / f'replay-{kind}.json').write_text(json.dumps(pick))
    print(kind, f"{(out / f'replay-{kind}.json').stat().st_size / 1e3:.0f} KB")
print('run.json', f"{(out / 'run.json').stat().st_size / 1e3:.0f} KB")
