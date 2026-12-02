"""A food-delivery city, simulated minute by minute for many worlds at once with NumPy.
Every world is one delivery day: orders appear (lunch and dinner rushes), restaurants cook, riders drive through
streets that are slower downtown and at rush hour. A policy decides who takes each order, whether to hold an order
for a better rider, and where idle riders wait. All worlds advance together, so a whole population of policies can
be scored on the same days in one pass."""
from dataclasses import dataclass

import numpy as np

DAY = 720          # minutes: 11:00 to 23:00
EXTRA = 90         # time after closing to finish deliveries
SIZE = 10.0        # the city is 10 km x 10 km
PROMISE = 35.0     # minutes promised to the customer
CAP = 2            # orders a rider can carry at once
STOPS = 2 * CAP
WINDOW = 48        # open orders a world looks at per minute
PER_MIN = 6        # most orders dispatched per world per minute
GIVE_UP = 45       # an order nobody takes within 45 minutes is cancelled
BUSY = 0.6         # demand level of the standard city: about 420 orders a day
RIDERS = 22


@dataclass
class City:
    rest: np.ndarray        # (R, 2) restaurant positions
    pop: np.ndarray         # (R,) how popular each restaurant is
    homes: np.ndarray       # (H, 2) centres where customers live
    home_w: np.ndarray      # (H,) share of customers per centre
    zones: np.ndarray       # (Z, 2) waiting spots riders can move to
    zone_demand: np.ndarray  # (24, Z) expected orders per minute picked up near each zone, by hour of the day


def rate(t):
    """Orders per minute: a quiet base, a lunch rush around 12:30, a bigger dinner rush around 19:00."""
    t = np.asarray(t, float)
    return 0.35 + 1.5 * np.exp(-((t - 90) / 45) ** 2) + 2.3 * np.exp(-((t - 480) / 75) ** 2)


def speed(t, xy):
    """km per minute: 24 km/h normally, slower in the centre and in the evening rush."""
    v = 0.40 * np.ones(xy.shape[:-1])
    centre = np.hypot(xy[..., 0] - SIZE / 2, xy[..., 1] - SIZE / 2) < 2.6
    v = np.where(centre, v * 0.78, v)
    if 360 <= t <= 510:
        v = v * 0.72
    return v


def make_city(seed=1, n_rest=34):
    g = np.random.default_rng(seed)
    hubs = np.array([[5.0, 5.2], [2.6, 7.4], [7.6, 3.0], [7.2, 7.8]])
    k = g.integers(0, len(hubs), n_rest)
    rest = np.clip(hubs[k] + g.normal(0, 0.75, (n_rest, 2)), 0.3, SIZE - 0.3)
    pop = g.gamma(1.6, 1.0, n_rest)
    pop /= pop.sum()
    homes = np.array([[1.8, 2.0], [3.4, 5.0], [6.0, 8.6], [8.6, 6.0], [5.0, 1.6], [1.6, 8.6], [8.4, 1.4]])
    home_w = np.array([.2, .18, .16, .14, .12, .1, .1])
    zx, zy = np.meshgrid(np.linspace(1.25, 8.75, 4), np.linspace(1.25, 8.75, 4))
    zones = np.stack([zx.ravel(), zy.ravel()], 1)
    # where pickups happen, as expected orders per minute near each zone, hour by hour
    near = np.argmin(np.abs(rest[:, None] - zones[None]).sum(-1), 1)
    share = np.bincount(near, weights=pop, minlength=len(zones))
    hours = rate(np.arange(24) * 60 + 30)
    return City(rest, pop, homes, home_w, zones, hours[:, None] * share[None])


@dataclass
class Days:
    """S delivery days, orders sorted by time, padded to the same length."""
    t: np.ndarray        # (S, O) order time (inf = padding)
    r: np.ndarray        # (S, O) restaurant index
    cust: np.ndarray     # (S, O, 2) customer position
    ready: np.ndarray    # (S, O) when the food is ready
    due: np.ndarray      # (S, O) promised delivery time
    n: np.ndarray        # (S,) orders per day
    rider0: np.ndarray   # (S, N, 2) where riders start
    kind: list = None    # (S,) 'normal', 'rain', 'event' or 'short'
    slow: np.ndarray = None  # (S,) speed multiplier for the day (rain is slower)
    off: np.ndarray = None   # (S, N) riders who did not turn up


KINDS = ['normal', 'rain', 'event', 'short']
STADIUM = np.array([7.4, 7.9])


def make_days(city, S, N, seed, busy=BUSY, kinds=None):
    """S delivery days. Kinds: a normal day; rain (slower roads, more orders); a stadium event (a late rush near the
    stadium); short-staffed (a quarter of the riders do not turn up)."""
    g = np.random.default_rng(seed)
    if kinds is None:
        kinds = list(g.choice(KINDS, S, p=[.55, .2, .15, .1]))
    days, slow, off = [], np.ones(S), np.zeros((S, N), bool)
    for s in range(S):
        kind = kinds[s]
        b = busy * (1.25 if kind == 'rain' else 1.0)
        slow[s] = 0.8 if kind == 'rain' else 1.0
        if kind == 'short':
            off[s, g.choice(N, N // 4, replace=False)] = True
        peak = rate(np.arange(DAY)).max() * b
        n = g.poisson(peak * DAY)
        t = np.sort(g.uniform(0, DAY, n))
        t = t[g.uniform(0, peak, n) < rate(t) * b * g.uniform(0.85, 1.15)]  # thinning gives the rushes
        r = g.choice(len(city.rest), len(t), p=city.pop)
        h = g.choice(len(city.homes), len(t), p=city.home_w)
        # customers order from nearby: mix of the home centre and the restaurant's own neighbourhood
        mix = g.uniform(0, 0.45, (len(t), 1))  # delivery apps only show restaurants near you
        cust = np.clip(mix * city.homes[h] + (1 - mix) * city.rest[r] + g.normal(0, 0.8, (len(t), 2)), 0.1, SIZE - 0.1)
        if kind == 'event':  # the match ends at 20:30: a burst of orders from the stadium's neighbourhood
            k = g.poisson(85)
            te = 570 + g.gamma(2.0, 18.0, k)
            near = np.argsort(np.abs(city.rest - STADIUM).sum(1))[:8]
            re = g.choice(near, k)
            ce = np.clip(STADIUM + g.normal(0, 0.7, (k, 2)), 0.1, SIZE - 0.1)
            keep = te < DAY
            t, r, cust = np.concatenate([t, te[keep]]), np.concatenate([r, re[keep]]), np.concatenate([cust, ce[keep]])
            o = np.argsort(t)
            t, r, cust = t[o], r[o], cust[o]
        prep = g.uniform(6, 18, len(t))
        days.append((t, r, cust, t + prep, t + PROMISE))
    O = max(len(d[0]) for d in days)
    pad = lambda a, v, shape=(): np.concatenate([a, np.full((O - len(a),) + shape, v)])  # noqa: E731
    out = Days(np.stack([pad(d[0], np.inf) for d in days]), np.stack([pad(d[1], 0).astype(int) for d in days]),
               np.stack([pad(d[2], 5.0, (2,)) for d in days]), np.stack([pad(d[3], np.inf) for d in days]),
               np.stack([pad(d[4], np.inf) for d in days]), np.array([len(d[0]) for d in days]),
               np.clip(city.zones[g.integers(0, len(city.zones), (S, N))] + g.normal(0, 0.5, (S, N, 2)), 0.1, SIZE - 0.1),
               list(kinds), slow, off)
    return out


def l1(a, b):
    return np.abs(a - b).sum(-1)


class World:
    """W worlds advanced together. World w plays day days[day_of[w]] with policy params[w]."""

    def __init__(self, city, days, day_of, params, policy, record=None):
        self.c, self.d, self.p, self.policy = city, days, params, policy
        self.day_of = np.asarray(day_of)
        W, N = len(self.day_of), days.rider0.shape[1]
        self.W, self.N = W, N
        O = days.t.shape[1]
        self.ot, self.ready, self.due = days.t[self.day_of], days.ready[self.day_of], days.due[self.day_of]
        self.rxy = city.rest[days.r[self.day_of]]          # (W, O, 2)
        self.cxy = days.cust[self.day_of]                   # (W, O, 2)
        self.pos = days.rider0[self.day_of].copy()          # (W, N, 2)
        self.stop = -np.ones((W, N, STOPS), int)            # order id at each stop
        self.kind = np.zeros((W, N, STOPS), int)            # 0 pick up, 1 drop off
        self.nst = np.zeros((W, N), int)
        self.aim = np.full((W, N, 2), np.nan)               # where an idle rider is heading
        self.taken = np.zeros((W, O), bool)
        self.picked = np.zeros((W, O), bool)
        self.done = np.full((W, O), np.nan)
        self.gone = np.zeros((W, O), bool)                  # cancelled: nobody took it in time
        self.who = -np.ones((W, O), int)                    # which rider took each order, and when
        self.t_take = np.full((W, O), np.nan)
        self.t_pick = np.full((W, O), np.nan)
        self.km = np.zeros(W)
        self.lo = np.zeros(W, int)                          # first order that may still be open
        self.mult = days.slow[self.day_of]                  # road speed of each world's day
        self.off = days.off[self.day_of]                    # riders who did not turn up
        self.wi = np.arange(W)[:, None]
        self.record = record                                # optional per-minute snapshots of world 0

    def v(self, t, xy):
        """Speed at these places for every world: the city's speed times the day's weather."""
        m = self.mult.reshape((-1,) + (1,) * (xy.ndim - 2))
        return speed(t, xy) * m

    # where each stop is
    def stop_xy(self):
        oid = np.maximum(self.stop, 0)
        r = self.rxy[self.wi[:, :, None], oid]
        c = self.cxy[self.wi[:, :, None], oid]
        return np.where(self.kind[..., None] == 0, r, c)

    def route(self, t):
        """Each rider's remaining route: where it ends and how long it takes."""
        xy = self.stop_xy()
        prev, left, end = self.pos, np.zeros((self.W, self.N)), self.pos.copy()
        for k in range(STOPS):
            on = k < self.nst
            leg = l1(prev, xy[:, :, k]) / self.v(t, xy[:, :, k])
            # waiting at a restaurant for food counts too
            oid = np.maximum(self.stop[:, :, k], 0)
            wait = np.where(self.kind[:, :, k] == 0, np.maximum(0, self.ready[self.wi, oid] - (t + left + leg)), 0)
            left = left + np.where(on, leg + wait, 0)
            end = np.where(on[..., None], xy[:, :, k], end)
            prev = np.where(on[..., None], xy[:, :, k], prev)
        return end, left

    def open_orders(self, t):
        idx = np.minimum(self.lo[:, None] + np.arange(WINDOW), self.ot.shape[1] - 1)
        arrived = self.ot[self.wi, idx] <= t
        ok = arrived & ~self.taken[self.wi, idx] & ~self.gone[self.wi, idx]
        # orders waiting too long are cancelled
        old = ok & (t - self.ot[self.wi, idx] > GIVE_UP)
        self.gone[self.wi.repeat(WINDOW, 1)[old], idx[old]] = True
        ok &= ~old
        first = np.argsort(~ok, axis=1, kind='stable')[:, :PER_MIN]
        pick = idx[self.wi, first]
        valid = ok[self.wi, first]
        return np.where(valid, pick, -1)

    def step(self, t):
        if t < DAY + 1:
            cand = self.open_orders(t)
            for k in range(cand.shape[1]):
                o = cand[:, k]
                live = o >= 0
                if not live.any():
                    break
                end, left = self.route(t)
                rider = self.policy.dispatch(self, t, np.maximum(o, 0), end, left)  # (W,) rider or -1 to hold
                go = live & (rider >= 0)
                w, n, oo = np.nonzero(go)[0], rider[go], o[go]
                j = self.nst[w, n]
                self.stop[w, n, j], self.kind[w, n, j] = oo, 0
                self.stop[w, n, j + 1], self.kind[w, n, j + 1] = oo, 1
                self.nst[w, n] += 2
                self.taken[w, oo] = True
                self.who[w, oo], self.t_take[w, oo] = n, t
                self.aim[w, n] = np.nan
            # advance the window past orders that are settled
            idx = np.minimum(self.lo[:, None] + np.arange(WINDOW), self.ot.shape[1] - 1)
            settled = self.taken[self.wi, idx] | self.gone[self.wi, idx]
            self.lo += np.argmin(np.concatenate([settled, np.zeros((self.W, 1), bool)], 1), 1)
            if t % 5 == 0:
                self.policy.reposition(self, t)
        self.move(t)
        if self.record is not None:
            self.record(self, t)

    def move(self, t):
        busy = self.nst > 0
        tgt = np.where(busy[..., None], self.stop_xy()[:, :, 0], np.where(np.isnan(self.aim), self.pos, self.aim))
        v = self.v(t, self.pos)
        d = tgt - self.pos
        mx = np.clip(d[..., 0], -v, v)
        my = np.clip(d[..., 1], -(v - np.abs(mx)), v - np.abs(mx))
        self.pos = self.pos + np.stack([mx, my], -1)
        self.km += (np.abs(mx) + np.abs(my)).sum(1)
        at = l1(self.pos, tgt) < 1e-6
        idle_arrived = ~busy & at
        self.aim[idle_arrived] = np.nan
        oid = np.maximum(self.stop[:, :, 0], 0)
        pick = busy & at & (self.kind[:, :, 0] == 0) & (self.ready[self.wi, oid] <= t + 1)
        drop = busy & at & (self.kind[:, :, 0] == 1)
        w, n = np.nonzero(pick)
        self.picked[w, oid[w, n]] = True
        self.t_pick[w, oid[w, n]] = t + 1
        w, n = np.nonzero(drop)
        self.done[w, oid[w, n]] = t + 1
        pop = pick | drop
        if pop.any():
            shifted = np.concatenate([self.stop[:, :, 1:], -np.ones((self.W, self.N, 1), int)], 2)
            kshift = np.concatenate([self.kind[:, :, 1:], np.zeros((self.W, self.N, 1), int)], 2)
            self.stop = np.where(pop[..., None], shifted, self.stop)
            self.kind = np.where(pop[..., None], kshift, self.kind)
            self.nst -= pop

    def run(self):
        for t in range(DAY + EXTRA):
            self.step(t)
        return self.score()

    def score(self):
        real = np.isfinite(self.ot)
        n = real.sum(1)
        done = np.isfinite(self.done) & real
        late = np.where(done, np.maximum(0, self.done - self.due), 0)
        on_time = (done & (late == 0)).sum(1)
        lost = (real & ~done).sum(1)
        mins = np.where(done, self.done - self.ot, 0).sum(1) / np.maximum(done.sum(1), 1)
        # what the business cares about: every late minute, every lost order, and fuel
        cost = late.sum(1) + 40 * lost + 0.6 * self.km
        return dict(cost=cost, on_time=on_time / n, lost=lost, late_min=late.sum(1) / n, avg_min=mins, km=self.km / n, orders=n)
