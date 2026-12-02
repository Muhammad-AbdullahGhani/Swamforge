"""Ways to run the fleet. Two standard strategies to beat, and the evolving one whose behaviour is set by its genes."""
import numpy as np

from sim import CAP, STOPS, l1, speed

INF = 1e9


def order_view(world, t, o, end, left):
    """Everything a dispatcher could know about giving order o (one per world) to each rider."""
    w = np.arange(world.W)
    rest, cust = world.rxy[w, o], world.cxy[w, o]
    v = world.v(t, end)
    eta = left + l1(end, rest[:, None]) / v                               # minutes until the rider reaches the restaurant
    wait = np.maximum(0, world.ready[w, o][:, None] - (t + eta))           # minutes it would stand there waiting for food
    trip = (l1(rest, cust) / world.v(t, rest[:, None])[:, 0])[:, None]
    late = np.maximum(0, t + eta + wait + trip - world.due[w, o][:, None])  # minutes it would arrive late
    orders = ((world.kind == 1) & (world.stop >= 0)).sum(2)              # orders the rider still has to deliver
    full = (orders >= CAP) | world.off
    return dict(eta=eta, wait=wait, late=late, load=orders, idle=(world.nst == 0).astype(float), full=full,
                age=(t - world.ot[w, o]), near=l1(world.pos, rest[:, None]))


class Nearest:
    """What most small delivery businesses do: the closest rider with room takes it, straight away."""
    name = 'Nearest rider'

    def dispatch(self, world, t, o, end, left):
        f = order_view(world, t, o, end, left)
        cost = np.where(f['full'], INF, f['near'])
        r = cost.argmin(1)
        return np.where(cost.min(1) < INF, r, -1)

    def reposition(self, world, t):
        pass


class Greedy:
    """A strong textbook rule: give it to whoever gets the food to the customer soonest."""
    name = 'Fastest arrival'

    def dispatch(self, world, t, o, end, left):
        f = order_view(world, t, o, end, left)
        cost = np.where(f['full'], INF, f['eta'] + f['wait'] + 3 * f['late'])
        r = cost.argmin(1)
        return np.where(cost.min(1) < INF, r, -1)

    def reposition(self, world, t):
        pass


# The genes, with the range each one may take. Readable on purpose: every evolved fleet can be explained.
GENES = [
    ('eta', 0, 2, 'weight on minutes until the rider reaches the restaurant'),
    ('wait', 0, 2, 'weight on minutes the rider would stand waiting for food'),
    ('late', 0, 6, 'weight on minutes the order would be late'),
    ('load', -10, 20, 'penalty for giving a second order to a busy rider'),
    ('idle', -10, 10, 'bonus for using a free rider'),
    ('hold', 0, 80, 'how bad the best match may be before the order is held back'),
    ('hold_age', 0, 10, 'how fast a held order becomes urgent, per minute waiting'),
    ('demand', 0, 40, 'pull of zones where orders are about to come in'),
    ('crowd', 0, 5, 'push away from zones that already have riders'),
    ('travel', 0, 5, 'cost of moving to another zone, per km'),
    ('stay', -5, 10, 'preference for staying put'),
]
LO = np.array([g[1] for g in GENES], float)
HI = np.array([g[2] for g in GENES], float)


# Situations a dispatcher can see for itself. A team has one set of genes per situation; the coordinator picks.
SITUATIONS = ['Normal', 'Rain', 'Surge', 'Short-staffed']
SITUATION_ABOUT = {'Normal': 'Ordinary trading', 'Rain': 'Roads are slower and more people order in',
                   'Surge': 'Orders are coming in far faster than usual for this hour', 'Short-staffed': 'Some riders did not turn up'}


def situation(world, t):
    """What the coordinator sees: who turned up, the weather, and whether orders are surging. One index per world."""
    from sim import BUSY, rate
    if getattr(world, '_sit_t', None) != t // 5:
        recent = ((world.ot > t - 20) & (world.ot <= t)).sum(1) / 20
        expected = rate(max(t - 10, 0)) * BUSY
        sit = np.zeros(world.W, int)
        sit = np.where(recent > 1.45 * expected, 2, sit)
        sit = np.where(world.mult < 1, 1, sit)
        sit = np.where(world.off.any(1), 3, sit)
        world._sit, world._sit_t = sit, t // 5
        world.seen = getattr(world, 'seen', np.zeros((world.W, len(SITUATIONS)), int))
        world.seen[np.arange(world.W), sit] += 1
    return world._sit


class Evolved:
    """Scores every rider for every order, and every zone for every idle rider, with its genes as weights.
    Genes are one set per fleet (a generalist) or one set per situation (a team of specialists and a coordinator)."""
    name = 'Evolved'

    def __init__(self, genes):
        self.g = np.asarray(genes, float)  # (W, G) or (W, SITUATIONS, G)
        self.sit = None

    def col(self, name):
        i = [n for n, *_ in GENES].index(name)
        g = self.g[np.arange(len(self.g)), self.sit] if self.g.ndim == 3 else self.g
        return g[:, i][:, None]

    def dispatch(self, world, t, o, end, left):
        self.sit = situation(world, t)
        f, c = order_view(world, t, o, end, left), self.col
        cost = c('eta') * f['eta'] + c('wait') * f['wait'] + c('late') * f['late'] + c('load') * f['load'] - c('idle') * f['idle']
        cost = np.where(f['full'], INF, cost)
        best, r = cost.min(1), cost.argmin(1)
        hold = best > (c('hold')[:, 0] + c('hold_age')[:, 0] * f['age'])
        return np.where((best < INF) & ~hold, r, -1)

    def reposition(self, world, t):
        self.sit = situation(world, t)
        z = world.c.zones
        hour = min(23, int((t + 20) // 60 + 11))
        demand = world.c.zone_demand[hour][None, None, :] * 10                    # orders per 10 minutes near each zone
        end, _ = world.route(t)
        where = np.argmin(np.abs(end[:, :, None] - z[None, None]).sum(-1), 2)      # which zone each rider will be in
        crowd = np.stack([(where == k).sum(1) for k in range(len(z))], 1)[:, None, :]
        dist = np.abs(world.pos[:, :, None] - z[None, None]).sum(-1)
        c = self.col
        score = c('demand')[:, :, None] * demand - c('crowd')[:, :, None] * crowd - c('travel')[:, :, None] * dist
        here = np.take_along_axis(score, where[..., None], 2)[..., 0] + c('stay')
        k = score.argmax(2)
        move = (world.nst == 0) & ~world.off & (score.max(2) > here)
        world.aim = np.where(move[..., None], z[k], world.aim)


def random_genes(n, rng):
    return LO + (HI - LO) * rng.uniform(0, 1, (n, len(GENES)))


def explain(genes):
    """What a set of genes means, in words."""
    g = dict(zip([n for n, *_ in GENES], genes))
    out = []
    out.append(f"Each minute until pick-up costs {g['eta']:.2f}, each minute waiting for food {g['wait']:.2f}, each late minute {g['late']:.2f}.")
    out.append(f"A rider already carrying an order needs {g['load']:.1f} points more; a free rider gets {g['idle']:.1f} points off.")
    if g['hold'] < 60:
        out.append(f"Orders are held back when the best match scores over {g['hold']:.0f}, less {g['hold_age']:.1f} per minute waited.")
    if g['demand'] > 3:
        out.append(f"Idle riders drift towards upcoming demand (pull {g['demand']:.0f}) and away from crowded zones (push {g['crowd']:.1f}).")
    return out


CAP = CAP
