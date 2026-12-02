"""Does evolution earn its keep? On the same 20 unseen days: two standard strategies, the same brain with weights a person
would choose, and the champion of every few generations (the learning curve)."""
import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'evo'))
from evolve import GA, evaluate, evaluate_policy  # noqa: E402
from policy import GENES, Greedy, Nearest, explain  # noqa: E402
from sim import RIDERS, make_city, make_days  # noqa: E402

N = RIDERS
city = make_city(1)
test = make_days(city, 20, N, seed=777)
print(f'test: 20 unseen days, {test.n.mean():.0f} orders a day on average, {N} riders')
base = {p.name: evaluate_policy(city, test, p) for p in (Nearest(), Greedy())}
# What a sensible person would set: minutes matter, lateness matters more, spread work, no holding, mild repositioning.
HAND = dict(eta=1.0, wait=0.5, late=3.0, load=6.0, idle=2.0, hold=80, hold_age=0, demand=10, crowd=1.0, travel=1.0, stay=2.0)
hand = np.array([HAND[g[0]] for g in GENES])
_, hs = evaluate(city, test, hand[None])
base['Same brain, hand-tuned'] = {k: v[0] for k, v in hs.items()}


def line(name, s):
    return f"  {name:<24} on time {100 * s['on_time'].mean():5.1f}%  late {s['late_min'].mean():5.2f} min/order  delivery {s['avg_min'].mean():5.1f} min  {s['km'].mean():4.2f} km/order  lost {s['lost'].mean():4.1f}/day  cost {s['cost'].mean():6.0f}"


for k, s in base.items():
    print(line(k, s))
gens = int(sys.argv[1]) if len(sys.argv) > 1 else 30
ga = GA(city, N, pop=int(sys.argv[2]) if len(sys.argv) > 2 else 40, days_per_gen=int(sys.argv[3]) if len(sys.argv) > 3 else 4)
t0 = time.time()
for i in range(gens):
    h = ga.step()
print(f'evolution: {time.time() - t0:.0f} s for {gens} generations ({(time.time() - t0) / gens:.1f} s each)')
marks = sorted({0, 1, 2, 5, 10, gens // 2, gens - 1})
champs = np.array([ga.history[g]['genes'] for g in marks])
cost, scores = evaluate(city, test, champs)
print('learning curve on the unseen days (champion of each generation):')
for k, g in enumerate(marks):
    print(f"  gen {g:3d}: on time {100 * scores['on_time'][k].mean():5.1f}%  cost {cost[k]:6.0f}")
k = len(marks) - 1
s = {key: v[k] for key, v in scores.items()}
print(line('Evolved (last gen)', s))
for b, bs in base.items():
    print(f"  vs {b}: cost {100 * (1 - s['cost'].mean() / bs['cost'].mean()):+.1f}%, on time {100 * (s['on_time'].mean() - bs['on_time'].mean()):+.1f} points, delivery {s['avg_min'].mean() - bs['avg_min'].mean():+.1f} min, wins {int((s['cost'] < bs['cost']).sum())} of 20 days")
print('\n'.join('  ' + x for x in explain(champs[k])))
