import sys, time
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'evo'))
import numpy as np
from evolve import GA, evaluate, evaluate_policy
from policy import Greedy
from sim import make_city, make_days, RIDERS
if __name__ == '__main__':
    city = make_city(1)
    d = make_days(city, 4, RIDERS, seed=3, kinds=['normal', 'rain', 'event', 'short'])
    for k, n in zip(d.kind, d.n): print(k, n)
    s = evaluate_policy(city, d, Greedy()); print('greedy on time by kind', dict(zip(d.kind, (100*s['on_time']).round(1))))
    ga = GA(city, pop=24, days_per_gen=4)
    for i in range(3):
        h = ga.step(); print('gen', h['gen'], h['mode'], 'best', round(h['best']), 'val', round(h['val']), 'record', round(h['record']), h['secs'], 's')
    ga.specialize()
    for i in range(2):
        h = ga.step(); print('gen', h['gen'], h['mode'], 'best', round(h['best']), 'val', round(h['val']), 'record', round(h['record']), h['secs'], 's')
    print(np.asarray(ga.champ).shape)
