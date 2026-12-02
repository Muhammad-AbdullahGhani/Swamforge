import json, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'evo'))
from replay import build
from sim import make_city, RIDERS
run = json.loads((ROOT / 'runs' / 'main.json').read_text())
city = make_city(1)
for kind in ['normal', 'rain', 'event', 'short']:
    t0 = time.time(); r = build(city, kind, run['team'], RIDERS)
    s = json.dumps(r)
    print(kind, f'{len(s)/1e3:.0f} KB', f'{time.time()-t0:.1f}s', 'orders', len(r['orders']), {k: round(100*v['score']['on_time'],1) for k, v in r['fleets'].items()}, 'situations seen', sorted(set(r['fleets']['evolved']['situation'])))
