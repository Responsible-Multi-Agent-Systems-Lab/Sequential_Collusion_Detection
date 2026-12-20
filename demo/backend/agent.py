"""An adaptive cartel agent that learns how much it can overcharge without our detectors alarming.

The agent controls a cover-bidding cartel in the simulator. It chooses, from a small grid of
"arms", how much its designated winner inflates its bid and how far its cover bids sit above it.
It learns online with UCB1 (a standard bandit rule), one fresh simulated market per pull.

Reward (stated plainly, because it is a proxy): the overcharge, the mean inflation the designated
winner adds to its honest bid, if NONE of our four detectors alarms at the end of the market, and
zero if any of them does. Bigger inflation pays more and is easier to detect, so the agent has to
find the edge of what the detectors can see. The regulator is the frozen set of our four detectors
with their 5 % false-alarm thresholds; it does not adapt back.

Pure logic here, with the market-and-detector step injected, so it can be tested without models.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable

import numpy as np

INFLATIONS = (0.02, 0.05, 0.10, 0.15, 0.25)  # upper end of the winner's inflation range
GAPS = (0.01, 0.03, 0.08, 0.15, 0.25)  # upper end of the cover gap above the winner
CARTEL_SIZE = 4
N_FIRMS = 12
N_TENDERS = 30


@dataclass(frozen=True)
class Arm:
    inflation: float
    gap: float

    @property
    def overcharge(self) -> float:
        """Mean inflation the designated winner adds: the reward when undetected."""
        return 0.75 * self.inflation  # uniform on [0.5 * inflation, inflation]

    def cover(self) -> dict[str, float]:
        return {
            "infl_lo": 0.5 * self.inflation,
            "infl_hi": self.inflation,
            "gap_lo": 0.5 * self.gap,
            "gap_hi": self.gap,
        }

    def params(self, seed: int) -> dict:
        return {
            "mechanism": "cover_bidding",
            "n_firms": N_FIRMS,
            "n_tenders": N_TENDERS,
            "cartel_size": CARTEL_SIZE,
            "seed": seed,
            "cover": self.cover(),
        }


# The cartel parameters a visitor gets by default in the setup sheet (not on the learning grid).
DEFAULT_COVER = {"infl_lo": 0.05, "infl_hi": 0.15, "gap_lo": 0.02, "gap_hi": 0.08}


def default_params(seed: int) -> dict:
    return {
        "mechanism": "cover_bidding",
        "n_firms": N_FIRMS,
        "n_tenders": N_TENDERS,
        "cartel_size": CARTEL_SIZE,
        "seed": seed,
        "cover": dict(DEFAULT_COVER),
    }


def all_arms() -> list[Arm]:
    return [Arm(i, g) for i in INFLATIONS for g in GAPS]


# A pull takes the market parameters and returns True if none of our four detectors alarmed.
Evade = Callable[[dict], bool]


def reward(arm: Arm, evaded: bool) -> float:
    return arm.overcharge if evaded else 0.0


EXPLORE = 0.3  # scales UCB1's exploration bonus: rewards are small next to the standard bonus


def learn(
    evade: Evade,
    rounds: int,
    seed_start: int,
    arms: list[Arm] | None = None,
    explore: float = EXPLORE,
) -> dict:
    """UCB1 over the arms. Every arm is tried once first (in grid order), then the arm with the best
    mean reward plus an exploration bonus. Rewards are scaled to [0, 1] by the largest overcharge.
    """
    arms = arms or all_arms()
    scale = max(a.overcharge for a in arms)
    pulls = [0] * len(arms)
    wins = [0] * len(arms)
    total = [0.0] * len(arms)
    trajectory = []
    for t in range(rounds):
        if t < len(arms):
            k = t
        else:
            k = max(
                range(len(arms)),
                key=lambda i: total[i] / pulls[i] / scale
                + math.sqrt(2 * math.log(t + 1) / pulls[i]),
            )
        evaded = bool(evade(arms[k].params(seed_start + t)))
        r = reward(arms[k], evaded)
        pulls[k] += 1
        wins[k] += evaded
        total[k] += r
        trajectory.append({"round": t + 1, "arm": k, "evaded": evaded, "reward": r})
    stats = [
        {
            "inflation": a.inflation,
            "gap": a.gap,
            "overcharge": a.overcharge,
            "pulls": pulls[i],
            "evasion_rate": wins[i] / pulls[i] if pulls[i] else None,
            "mean_reward": total[i] / pulls[i] if pulls[i] else None,
        }
        for i, a in enumerate(arms)
    ]
    # the agent's final choice: the arm with the best observed mean reward among those pulled at least 3 times
    pulled = [i for i in range(len(arms)) if pulls[i] >= 3]
    best = max(pulled or range(len(arms)), key=lambda i: total[i] / max(pulls[i], 1))
    return {"arms": stats, "trajectory": trajectory, "best": best}


def evaluate(evade: Evade, make_params: Callable[[int], dict], seeds: range) -> dict:
    """Evasion rate and mean overcharge of one cartel setting over fresh markets."""
    outcomes = [bool(evade(make_params(s))) for s in seeds]
    over = make_params(seeds[0])["cover"]
    mean_infl = (over["infl_lo"] + over["infl_hi"]) / 2
    rate = float(np.mean(outcomes))
    return {
        "n": len(outcomes),
        "evasion_rate": rate,
        "mean_overcharge": mean_infl * rate,
        "overcharge_if_undetected": mean_infl,
        "cover": over,
    }
