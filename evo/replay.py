"""One delivery day played by two fleets, minute by minute, for the browser to animate side by side."""
import numpy as np

from policy import SITUATIONS, Evolved, Greedy, situation
from sim import DAY, EXTRA, KINDS, STADIUM, World, make_days, rate


def track(city, days, policy, genes=None):
    """Run one world and keep every rider's position and job each minute, and what the coordinator saw."""
    pos, state, sits = [], [], []

    def rec(w, t):
        pos.append(np.round(w.pos[0] * 100).astype(int))
        state.append(np.where(w.nst[0] == 0, 0, np.where(w.kind[0, :, 0] == 0, 1, 2)) - 1 * w.off[0])
        if genes is not None:
            sits.append(int(situation(w, t)[0]))
    params = np.asarray(genes if genes is not None else np.zeros(11))[None]
    w = World(city, days, [0], params, policy if genes is None else Evolved(params), record=rec)
    score = w.run()
    real = np.isfinite(w.ot[0])
    orders = [[_n(w.who[0, i]), _n(w.t_take[0, i]), _n(w.t_pick[0, i]), _n(w.done[0, i]), bool(w.gone[0, i])] for i in np.nonzero(real)[0]]
    return dict(pos=np.stack(pos).transpose(1, 0, 2).reshape(len(pos[0]), -1).tolist(), state=np.stack(state).T.tolist(), orders=orders,
                situation=sits, score={k: float(v[0]) for k, v in score.items()})


def _n(v):
    return None if v is None or (isinstance(v, float) and np.isnan(v)) or (isinstance(v, (int, np.integer)) and v < 0) else round(float(v), 1)


def build(city, kind, team, n_riders, seed=4242):
    assert kind in KINDS
    days = make_days(city, 1, n_riders, seed=seed + KINDS.index(kind), kinds=[kind])
    real = np.isfinite(days.t[0])
    orders = [[round(float(days.t[0, i]), 1), int(days.r[0, i]), round(float(days.cust[0, i, 0]), 2), round(float(days.cust[0, i, 1]), 2), round(float(days.due[0, i]), 1), round(float(days.ready[0, i]), 1)]
              for i in np.nonzero(real)[0]]
    return dict(kind=kind, minutes=DAY + EXTRA, day=DAY, riders=n_riders, orders=orders, off=np.nonzero(days.off[0])[0].tolist(),
                rate=[round(float(x), 3) for x in rate(np.arange(0, DAY, 10))], situations=SITUATIONS,
                fleets=dict(textbook=track(city, days, Greedy()), evolved=track(city, days, None, team)),
                city=dict(rest=np.round(city.rest, 2).tolist(), zones=city.zones.tolist(), stadium=STADIUM.tolist(), homes=city.homes.tolist()))
