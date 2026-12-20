"""Cartel members as learning agents who can defect (upgrade item 4).

In the earlier cartel scenes a cartel is imposed: members follow the agreement. Here each member is an
independent Q-learning agent that decides, tender by tender, whether to COMPLY with the cover-bidding
agreement or DEFECT. The rules of the game are our assumptions, stated plainly:

* Agreement: the lowest-cost present member is the designated winner and inflates its bid; the other present
  members cover above it (the same cover bidding as elsewhere in the project, default cover parameters).
* Payoffs (margin = (winning bid - own cost) / public estimate, per tender):
  - if the cartel wins while everyone present complies, the designated winner's margin is shared equally among
    the compliant present members (a side payment);
  - a defector that wins keeps its own margin and nobody else is paid;
  - a firm that does not win earns 0; a cartel that is undercut by an outsider earns 0.
* Defecting: the designated winner defects by bidding its honest (competitive) bid; a cover member defects by
  undercutting the designated winner's bid by 0.2 % (never below its own cost plus 0.3 %).
* Enforcement: members see every bid. After a tender in which any present member defected, all members bid
  honestly for the next ``punish`` tenders (a price war). ``punish = 0`` means no enforcement.
* Learning: one Q-table per cartel slot, state = (designated winner or cover, price war or not), two actions,
  epsilon-greedy, learning rate 0.1, discount 0.9. Slots are exchangeable (member identities are random per
  market), so a slot's learning is shared across markets.

Everything is simulated; nothing here claims real cartels behave like this. The question it answers is narrow:
given these incentives, does a learning member defect, and what does that do to the price and to our detectors?
"""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from bidrig.collusion import Mechanism, _rig
from bidrig.simulator import MarketSpec, sample_config, simulate_market
from demo.backend import agent as agent_mod
from demo.backend import service

COMPLY, DEFECT = 0, 1
N_STATES = 4  # role (0 designated winner, 1 cover) x price war (0 no, 1 yes)
UNDERCUT = 0.998
COST_FLOOR = 1.003
TRAIN_SEED0 = 70_000  # training markets: TRAIN_SEED0 + episode
EVAL_SEED0 = 80_000  # fresh evaluation markets
MAX_EPISODES = 10_000  # keeps training seeds below EVAL_SEED0


def state_index(role: int, war: bool) -> int:
    return 2 * role + int(war)


class Learner:
    """One member's Q-table."""

    def __init__(self, rng: np.random.Generator, alpha: float = 0.1, gamma: float = 0.9):
        self.q = np.zeros((N_STATES, 2))
        self.rng, self.alpha, self.gamma = rng, alpha, gamma

    def act(self, s: int, eps: float) -> int:
        if self.rng.random() < eps:
            return int(self.rng.integers(2))
        a = self.q[s]
        return int(self.rng.integers(2)) if a[0] == a[1] else int(np.argmax(a))

    def update(self, s: int, a: int, r: float, s2: int) -> None:
        self.q[s, a] += self.alpha * (r + self.gamma * self.q[s2].max() - self.q[s, a])


@dataclass
class MarketLog:
    """What happened inside one market (filled by the mechanism)."""

    punish_left: int = 0
    pending: dict = field(default_factory=dict)
    reward: np.ndarray | None = None
    decisions: int = 0  # member decisions taken outside a price war
    defections: int = 0
    tenders: list = field(default_factory=list)  # per tender: "C", "D", "P" or "-"


class LearningCartel(Mechanism):
    """Cover-bidding cartel whose members learn to comply or defect.

    ``policy``: "learn" (agents choose), "comply" (everyone always complies: the imposed cartel) or "honest"
    (everyone always bids honestly: the no-cartel baseline, with the same payoff accounting).
    """

    name = "learning_cartel"
    label = 1

    def __init__(
        self,
        punish: int,
        size: int = agent_mod.CARTEL_SIZE,
        n_firms: int = agent_mod.N_FIRMS,
        policy: str = "learn",
        seed: int = 0,
        eps: float = 0.0,
        learn: bool = True,
    ):
        if policy not in ("learn", "comply", "honest"):
            raise ValueError(f"unknown policy {policy!r}")
        if punish < 0:
            raise ValueError("punish must be 0 or more")
        self.punish, self.size, self.policy = punish, size, policy
        self.eps, self.learn = eps, learn
        self.share_range = (size / n_firms, size / n_firms)
        ss = np.random.SeedSequence(seed)
        self.learners = [Learner(np.random.default_rng(s)) for s in ss.spawn(size)]
        self.log = MarketLog()

    def sample_params(self, cfg, rng):
        return {"members": self.sample_members(cfg, rng), **agent_mod.DEFAULT_COVER}

    def init_state(self, cfg, params, rng):
        self.log = MarketLog(reward=np.zeros(self.size))
        return {}

    def _actions(self, states: list[int], war: bool) -> list[int]:
        if self.policy == "comply":
            return [COMPLY] * len(states)
        if self.policy == "honest":
            return [DEFECT] * len(states)
        return [self.learners[i].act(s, self.eps) for i, s in enumerate(states)]

    def apply(self, ctx, cfg, params, state):
        log = self.log
        members = params["members"]
        slot_of = {int(m): i for i, m in enumerate(members)}
        present = members[ctx.part[members]]
        if len(present) < 2:
            log.pending = {}
            log.tenders.append("-")
            return ctx.bids, False
        war = log.punish_left > 0
        win = int(present[np.argmin(ctx.cost[present])])
        slots = [slot_of[int(m)] for m in present]
        states = [state_index(0 if int(m) == win else 1, war) for m in present]

        if self.learn and self.policy == "learn":
            for slot, (s, a, r) in log.pending.items():
                s2 = states[slots.index(slot)] if slot in slots else state_index(1, war)
                self.learners[slot].update(s, a, r, s2)
        log.pending = {}

        actions = self._actions(states, war)
        defect = {int(m): a == DEFECT for m, a in zip(present, actions)}
        if war or self.policy == "honest":
            bids = ctx.bids.copy()  # everyone bids honestly
        else:
            bids = _rig(ctx, params, present, win)
            if defect[win]:
                bids[win] = ctx.honest[win]
            target = bids[win]
            for m in present:
                m = int(m)
                if m != win and defect[m]:
                    bids[m] = max(target * UNDERCUT, ctx.cost[m] * COST_FLOOR)

        winner = int(np.nanargmin(bids))
        rent = np.zeros(len(present))
        if winner in defect:
            margin = (bids[winner] - ctx.cost[winner]) / ctx.estimate
            k = int(np.flatnonzero(present == winner)[0])
            if war or self.policy == "honest" or defect[winner]:
                rent[k] = margin
            else:
                comply = np.array([not defect[int(m)] for m in present])
                rent[comply] = margin / comply.sum()
        for slot, r in zip(slots, rent):
            log.reward[slot] += r
        if self.learn and self.policy == "learn":
            log.pending = {slot: (s, a, r) for slot, s, a, r in zip(slots, states, actions, rent)}

        any_defect = (not war) and self.policy == "learn" and any(defect.values())
        if not war and self.policy != "honest":
            log.decisions += len(present)
            log.defections += sum(defect.values())
        if war:
            log.punish_left -= 1
            log.tenders.append("P")
        elif any_defect:
            log.punish_left = self.punish
            log.tenders.append("D")
        else:
            log.tenders.append("C")
        return bids, not war and not any_defect


def play(
    mech: LearningCartel,
    seed: int,
    n_firms: int = agent_mod.N_FIRMS,
    n_tenders: int = agent_mod.N_TENDERS,
):
    """Simulate one market with the given cartel (same market stream as the demo's simulator)."""
    spec = MarketSpec(n_firms=((n_firms, n_firms),), n_tenders=((n_tenders, n_tenders),))
    rng = np.random.default_rng([seed, service.DEMO_STREAM])
    cfg = sample_config(spec, rng)
    params = mech.sample_params(cfg, rng)
    return simulate_market(cfg, mech, rng, params), mech.log


def _run(mech: LearningCartel, episodes: int, eps_start: float, eps_end: float):
    """Train ``mech`` on fresh markets with epsilon falling linearly, yielding (episode, cartel, market, log)."""
    if episodes > MAX_EPISODES:
        raise ValueError("too many episodes: training seeds would reach the evaluation range")
    for e in range(episodes):
        mech.eps = eps_start + (eps_end - eps_start) * e / max(episodes - 1, 1)
        m, log = play(mech, TRAIN_SEED0 + e)
        yield e, mech, m, log
    mech.eps, mech.learn = 0.0, False  # frozen and greedy once training is over


def train_steps(
    punish: int,
    episodes: int,
    seed: int = 0,
    size: int = agent_mod.CARTEL_SIZE,
    eps_start: float = 0.3,
    eps_end: float = 0.02,
):
    """Like ``train`` but a generator that yields (episode, cartel, market, log) after every episode, so a caller
    can watch the members learn. The cartel is frozen when the generator is exhausted."""
    mech = LearningCartel(punish, size=size, policy="learn", seed=seed, learn=True)
    yield from _run(mech, episodes, eps_start, eps_end)


def train(
    punish: int,
    episodes: int,
    seed: int = 0,
    size: int = agent_mod.CARTEL_SIZE,
    eps_start: float = 0.3,
    eps_end: float = 0.02,
):
    """Train one set of learners over ``episodes`` fresh markets with epsilon falling linearly."""
    mech = LearningCartel(punish, size=size, policy="learn", seed=seed, learn=True)
    for _ in _run(mech, episodes, eps_start, eps_end):
        pass
    return mech


def q_summary(mech: LearningCartel) -> dict:
    """What the members currently prefer, averaged over the cartel's slots: the value of complying (index 0) and of
    defecting (index 1) for the designated winner and for a cover member, outside a price war."""
    q = np.mean([lrn.q for lrn in mech.learners], axis=0)
    return {
        "winner": [
            float(q[state_index(0, False), COMPLY]),
            float(q[state_index(0, False), DEFECT]),
        ],
        "cover": [float(q[state_index(1, False), COMPLY]), float(q[state_index(1, False), DEFECT])],
    }


def market_price(m) -> float:
    won = m.bids[np.arange(len(m.winners)), m.winners]
    return float(np.mean(won / m.estimate))


def evaluate(mech: LearningCartel, n: int, alarm=None, seed0: int = EVAL_SEED0) -> dict:
    """Greedy play on fresh markets: price, defection, price-war share, member payoff, and (if ``alarm`` is
    given: a function market -> bool) how often our detectors alarm."""
    prices, rewards, alarms, timelines = [], [], [], []
    decisions = defections = tenders = war = 0
    for i in range(n):
        m, log = play(mech, seed0 + i)
        prices.append(market_price(m))
        rewards.append(log.reward.sum() / (len(log.tenders) * mech.size))
        decisions += log.decisions
        defections += log.defections
        tenders += len(log.tenders)
        war += log.tenders.count("P")
        if alarm is not None:
            alarms.append(bool(alarm(m)))
        if i < 3:
            timelines.append("".join(log.tenders))
    out = {
        "n": n,
        "price": float(np.mean(prices)),
        "member_payoff": float(np.mean(rewards)),
        "defection_rate": defections / decisions if decisions else 0.0,
        "war_share": war / tenders if tenders else 0.0,
        "timelines": timelines,
    }
    if alarm is not None:
        out["alarm_rate"] = float(np.mean(alarms))
    return out
