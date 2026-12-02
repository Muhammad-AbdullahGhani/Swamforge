"""A live evolution run for the web page: writes one JSON line per generation (and per new specialist) to a file.
Usage: python tools/live.py <out.jsonl> <population> <generations>"""
import json
import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'evo'))
from evolve import GA  # noqa: E402
from policy import SITUATIONS, explain  # noqa: E402
from sim import RIDERS, make_city  # noqa: E402


def main():
    out, pop, gens = Path(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3])
    f = out.open('w', encoding='utf8')

    def emit(d):
        f.write(json.dumps(d) + '\n')
        f.flush()
    city = make_city(1)
    ga = GA(city, RIDERS, pop=pop, days_per_gen=6, seed=int(time.time()) % 10_000)
    emit(dict(kind='start', pop=pop, gens=gens, at=time.time()))
    split = [int(gens * 0.45), int(gens * 0.65), int(gens * 0.82)]
    for g in range(gens):
        if g in split:
            r = ga.spawn()
            if r:
                emit(dict(kind='spawn', gen=g, situation=r[0], why=r[1]))
        h = ga.step()
        h = {k: v for k, v in h.items() if k != 'genes'}
        h['costs'] = h['costs']
        h['kind'] = 'gen'
        emit(h)
    champ = np.asarray(ga.champ)
    team = champ if champ.ndim == 2 else np.repeat(champ[None], len(SITUATIONS), 0)
    emit(dict(kind='done', record=ga.champ_val, active=[SITUATIONS[k] for k in ga.active], explain={SITUATIONS[i]: explain(team[i]) for i in range(len(SITUATIONS))}, team=team.tolist()))
    f.close()


if __name__ == '__main__':
    main()
