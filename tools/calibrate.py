import sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'evo'))
import numpy as np
from evolve import evaluate_policy
from policy import Greedy, Nearest
from sim import make_city, make_days
city = make_city(1)
for busy, N in [(0.6, 20), (0.7, 20), (0.7, 22), (0.8, 22)]:
    d = make_days(city, 8, N, seed=777, busy=busy)
    r = {p.name: evaluate_policy(city, d, p) for p in (Nearest(), Greedy())}
    print(busy, N, f'{d.n.mean():.0f} orders/day', ' | '.join(f"{k}: on time {100*s['on_time'].mean():.1f}% lost {s['lost'].mean():.1f} avg {s['avg_min'].mean():.1f} min" for k, s in r.items()))
