"""The full experiment, saved for the app to replay: a generalist evolves, then splits into specialists.
Everything is compared on the same 20 unseen days. Usage: python tools/experiment.py [gens_per_phase] [population]"""
import json
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'evo'))
from evolve import GA, evaluate, evaluate_policy  # noqa: E402
from policy import GENES, SITUATIONS, Greedy, Nearest, explain  # noqa: E402
from sim import RIDERS, make_city, make_days  # noqa: E402

HAND = dict(eta=1.0, wait=0.5, late=3.0, load=6.0, idle=2.0, hold=80, hold_age=0, demand=10, crowd=1.0, travel=1.0, stay=2.0)
TEST_KINDS = ['normal'] * 8 + ['rain'] * 4 + ['event'] * 4 + ['short'] * 4


def summary(s, kinds):
    out = {k: float(np.mean(v)) for k, v in s.items()}
    out['by_kind'] = {k: dict(on_time=float(np.mean([s['on_time'][i] for i in range(len(kinds)) if kinds[i] == k])),
                              cost=float(np.mean([s['cost'][i] for i in range(len(kinds)) if kinds[i] == k]))) for k in dict.fromkeys(kinds)}
    out['per_day_cost'] = [float(x) for x in s['cost']]
    return out


def main():
    gens = int(sys.argv[1]) if len(sys.argv) > 1 else 25
    pop = int(sys.argv[2]) if len(sys.argv) > 2 else 40
    city = make_city(1)
    test = make_days(city, len(TEST_KINDS), RIDERS, seed=777, kinds=TEST_KINDS)
    t0 = time.time()
    res = {p.name: summary(evaluate_policy(city, test, p), test.kind) for p in (Nearest(), Greedy())}
    hand = np.array([HAND[g[0]] for g in GENES])
    _, hs = evaluate(city, test, hand[None])
    res['Hand-tuned'] = summary({k: v[0] for k, v in hs.items()}, test.kind)
    ga = GA(city, RIDERS, pop=pop, days_per_gen=6)
    for i in range(gens):
        h = ga.step()
        if i % 5 == 0 or i == gens - 1:
            print(f"gen {h['gen']:3d} {h['mode']:<11} train best {h['best']:6.0f}  validation {h['val']:6.0f}  record {h['record']:6.0f}  ({h['secs']} s)", flush=True)
    general = np.array(ga.champ)
    _, gs = evaluate(city, test, general[None])
    res['Evolved generalist'] = summary({k: v[0] for k, v in gs.items()}, test.kind)
    team_gens = gens
    for n in range(3):  # three rounds: find the weakest situation, create its specialist, evolve the team
        name, why = ga.spawn()
        print(f"gen {ga.gen}: new specialist for {name} (champion on time by situation: {', '.join(f'{k} {100 * v:.0f}%' for k, v in why.items())})", flush=True)
        for i in range(team_gens // 2 if n < 2 else team_gens):
            h = ga.step()
            if i % 5 == 0:
                print(f"gen {h['gen']:3d} {'+'.join(h['active']):<34} train best {h['best']:6.0f}  validation {h['val']:6.0f}  record {h['record']:6.0f}  ({h['secs']} s)", flush=True)
    team = np.array(ga.champ)
    _, ts = evaluate(city, test, team[None])
    res['Evolved specialists'] = summary({k: v[0] for k, v in ts.items()}, test.kind)
    secs = time.time() - t0
    print(f'\n{secs:.0f} s in all\n')
    for k, s in res.items():
        print(f"{k:<22} on time {100 * s['on_time']:5.1f}%  delivery {s['avg_min']:5.1f} min  {s['km']:4.2f} km/order  lost {s['lost']:4.1f}/day  cost {s['cost']:6.0f}  | " +
              '  '.join(f"{kk} {100 * v['on_time']:.0f}%" for kk, v in s['by_kind'].items()))
    out = ROOT / 'runs'
    out.mkdir(exist_ok=True)
    run = dict(made=time.strftime('%Y-%m-%d %H:%M'), secs=secs, pop=pop, gens=gens, riders=RIDERS, test_kinds=TEST_KINDS, results=res,
               history=ga.history, tree=ga.tree, generalist=general.tolist(), team=team.tolist(), hand=hand.tolist(),
               genes=[dict(name=g[0], lo=g[1], hi=g[2], about=g[3]) for g in GENES], situations=SITUATIONS, events=ga.events,
               explain=dict(generalist=explain(general), team={SITUATIONS[i]: explain(team[i]) for i in range(len(SITUATIONS))}))
    (out / 'main.json').write_text(json.dumps(run))
    print(f"saved {out / 'main.json'}")


if __name__ == '__main__':
    main()
