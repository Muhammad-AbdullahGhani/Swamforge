"""Evolution: a population of fleets is scored on the same delivery days; the best breed, mutate and replace the rest.
Champions are chosen on separate validation days, so a lucky generation cannot fool the record. A champion can split
into a team of specialists, one per part of the day, which then evolve on their own."""
import os
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np

from policy import GENES, HI, LO, SITUATIONS, Evolved, random_genes
from sim import RIDERS, World, make_days

TRAIN_KINDS = ['normal', 'rain', 'event', 'short', 'normal', 'rain']
VAL_KINDS = ['normal'] * 3 + ['rain'] * 2 + ['event'] * 2 + ['short'] * 2
KIND_SIT = {'normal': 0, 'rain': 1, 'event': 2, 'short': 3}

_pool = None


def pool():
    global _pool
    if _pool is None:
        _pool = ProcessPoolExecutor(max_workers=max(1, min(6, (os.cpu_count() or 2) - 2)))
    return _pool


def _run(args):
    city, days, day_of, params = args
    return World(city, days, day_of, params, Evolved(params)).run()


def evaluate(city, days, genes, parallel=True):
    """Mean cost of each fleet over all the given days (lower is better), plus every score per fleet and day."""
    genes = np.asarray(genes, float)
    P, S = len(genes), len(days.n)
    day_of = np.tile(np.arange(S), P)
    params = np.repeat(genes, S, 0)
    if parallel and P * S >= 24:
        parts = np.array_split(np.arange(P * S), min(len(params), pool()._max_workers))
        outs = list(pool().map(_run, [(city, days, day_of[i], params[i]) for i in parts if len(i)]))
        s = {k: np.concatenate([o[k] for o in outs]) for k in outs[0]}
    else:
        s = _run((city, days, day_of, params))
    return s['cost'].reshape(P, S).mean(1), {k: v.reshape(P, S) for k, v in s.items()}


def evaluate_policy(city, days, policy):
    S = len(days.n)
    return World(city, days, np.arange(S), np.zeros((S, len(GENES))), policy).run()


class GA:
    def __init__(self, city, n_riders=RIDERS, pop=40, days_per_gen=6, seed=0, elite=4, tour=3, val_days=8):
        self.city, self.N, self.P, self.S = city, n_riders, pop, days_per_gen
        self.g = np.random.default_rng(seed)
        self.genes = random_genes(pop, self.g)
        self.sigma = 0.10
        self.elite, self.tour, self.gen = elite, tour, 0
        self.val = make_days(city, len(VAL_KINDS), n_riders, seed=555, kinds=VAL_KINDS)
        self.active, self.events = [0], []
        self.champ, self.champ_val = None, np.inf
        self.history, self.tree = [], []      # one line per generation; who descended from whom
        self.ids = list(range(pop))
        self.next_id = pop
        self.parents = {i: [] for i in self.ids}
        self.mode = 'generalist'

    def weakest(self):
        """Where does the champion struggle most? Scored on the validation days, situation by situation."""
        _, vs = evaluate(self.city, self.val, np.asarray(self.champ)[None])
        by = {}
        for i, k in enumerate(self.val.kind):
            by.setdefault(KIND_SIT[k], []).append(vs['on_time'][0][i])
        free = [k for k in by if k not in self.active]
        return min(free, key=lambda k: np.mean(by[k])) if free else None, {SITUATIONS[k]: float(np.mean(v)) for k, v in by.items()}

    def spawn(self, k=None):
        """Create a specialist: the champion is copied into situation k, which from now on evolves on its own."""
        if self.mode == 'generalist':  # every fleet becomes a team whose members are all the same generalist
            self.genes = np.repeat(self.genes[:, None], len(SITUATIONS), 1)
            self.champ = np.repeat(np.asarray(self.champ)[None], len(SITUATIONS), 0)
            self.mode, self.active = 'team', [0]
        k, scores = (k, None) if k is not None else self.weakest()
        if k is None:
            return None
        self.active.append(k)
        self.genes[:, k] = self.genes[:, 0] + self.g.normal(0, 0.03, self.genes[:, 0].shape) * (HI - LO)
        self.genes[0] = self.champ
        self.sigma = 0.06  # a team has four times the genes: smaller steps
        self.events.append(dict(gen=self.gen, kind='spawn', situation=SITUATIONS[k], why=scores))
        return SITUATIONS[k], scores

    def step(self):
        t0 = time.time()
        # fresh days every generation, shared by all, always with every kind of day so each specialist gets practice
        kinds = (TRAIN_KINDS * 2)[:self.S]
        days = make_days(self.city, self.S, self.N, seed=10_000 + self.gen, kinds=kinds)
        cost, scores = evaluate(self.city, days, self.genes)
        order = np.argsort(cost)
        # the best few are tried on the validation days; the record only changes when one of them is truly better
        top = order[:3]
        vcost, vs = evaluate(self.city, self.val, self.genes[top])
        k = int(np.argmin(vcost))
        new_record = vcost[k] < self.champ_val
        if new_record:
            self.champ, self.champ_val = self.genes[top[k]].copy(), float(vcost[k])
        self.history.append(dict(gen=self.gen, mode=self.mode, active=[SITUATIONS[k] for k in self.active], best=float(cost[order[0]]), mean=float(cost.mean()), worst=float(cost.max()), val=float(vcost[k]),
                                 record=float(self.champ_val), new_record=bool(new_record), on_time=float(vs['on_time'][k].mean()), genes=self.champ.tolist(),
                                 secs=round(time.time() - t0, 2), costs=cost.round(1).tolist()))
        # breed the next generation
        nxt, ids, parents = [self.genes[i] for i in order[:self.elite]], [self.ids[i] for i in order[:self.elite]], {}
        while len(nxt) < self.P:
            a, b = (min(self.g.integers(0, self.P, self.tour), key=lambda i: cost[i]) for _ in range(2))
            mix = self.g.uniform(-0.25, 1.25, self.genes.shape[1:])            # blend crossover, gene by gene
            child = self.genes[a] + mix * (self.genes[b] - self.genes[a])
            child = child + self.g.normal(0, self.sigma, child.shape) * (HI - LO)  # mutation
            child = np.clip(child, LO, HI)
            if self.mode == 'team':  # situations without their own specialist follow the normal one
                for k in range(len(SITUATIONS)):
                    if k not in self.active:
                        child[k] = child[0]
            nxt.append(child)
            ids.append(self.next_id)
            parents[self.next_id] = [self.ids[a], self.ids[b]]
            self.next_id += 1
        self.tree.append(dict(gen=self.gen, ids=list(self.ids), cost=cost.round(1).tolist(), parents=parents))
        self.genes, self.ids = np.array(nxt), ids
        self.gen += 1
        return self.history[-1]
