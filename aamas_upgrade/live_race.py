"""A live arms race: a learning cartel against a regulator that retrains, small enough to watch (a visitor's run).

Differences from the recorded race (`arms_race.py`, `run_arms_race.py`), all stated to the visitor:
* the cartel tries settings in batches of 12 at a time (batched UCB: untried settings first, then the best upper
  confidence bounds, each setting at most once per batch) so a batch can be scored in parallel; the recorded race
  tried one setting at a time;
* far fewer tries per round (default 96, against 250), fewer rounds and fewer held-out markets, so every rate is
  noisier than the recorded one;
* when the regulator retrains, ``bandit_selected_boosting`` keeps the signal groups it chose at the start and only refits its model
  on them (re-running its selection takes about 15 s per round); the other three detectors are refitted in full.
Everything else is the same: the cartel's reward is the winner's inflation when none of the four detectors alarms,
the regulator adds every market the cartel played as a collusion example and resets each detector's threshold for 5 %
false alarms on the same honest markets, and the held-out markets are never used for training. Simulated data only.

The market-and-regulator pieces are injected, so the loop is tested without the real detectors.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Callable, Iterator, Protocol

import numpy as np

from aamas_upgrade import arms_race
from demo.backend import agent

BATCH = 12
SEED_BASE = 800_000  # a live run's seeds sit above every recorded run's: SEED_BASE + visitor_seed * 100_000 + ...
MAX_ROUNDS = 6
MAX_TRIES = 144
MIN_TRIES = 36
MAX_HELDOUT = 40
MIN_HELDOUT = 12


class Regulator(Protocol):
    def evaded(self, rows: np.ndarray) -> np.ndarray: ...
    def update(self, new_collusive_rows: np.ndarray) -> None: ...
    def snapshot(self) -> dict: ...


RowsFn = Callable[[list[dict]], np.ndarray]


@dataclass
class LiveConfig:
    rounds: int = 4
    tries: int = 96
    heldout: int = 24
    seed: int = 0  # the visitor's run number


def validate(cfg: LiveConfig) -> None:
    if not 1 <= cfg.rounds <= MAX_ROUNDS:
        raise ValueError(f"rounds must be between 1 and {MAX_ROUNDS}")
    if not MIN_TRIES <= cfg.tries <= MAX_TRIES or cfg.tries % BATCH:
        raise ValueError(f"tries must be a multiple of {BATCH} between {MIN_TRIES} and {MAX_TRIES}")
    if not MIN_HELDOUT <= cfg.heldout <= MAX_HELDOUT:
        raise ValueError(f"heldout must be between {MIN_HELDOUT} and {MAX_HELDOUT}")
    if not 0 <= cfg.seed <= 9:
        raise ValueError("seed must be between 0 and 9")


def ucb_batch(pulls: list[int], total: list[float], scale: float, k: int) -> list[int]:
    """The next ``k`` distinct settings to try: untried ones first (grid order), then the largest upper confidence
    bounds (the same bound as the recorded race: mean reward over its scale plus sqrt(2 ln(t + 1) / pulls)).
    """
    untried = [i for i, n in enumerate(pulls) if n == 0]
    picks = untried[:k]
    if len(picks) < k:
        t = sum(pulls)
        tried = [i for i, n in enumerate(pulls) if n > 0]
        bound = {
            i: total[i] / pulls[i] / scale + math.sqrt(2 * math.log(t + 1) / pulls[i])
            for i in tried
        }
        picks += sorted(tried, key=lambda i: -bound[i])[: k - len(picks)]
    return picks


def run_live(rows_fn: RowsFn, regulator: Regulator, cfg: LiveConfig, arms=None) -> Iterator[dict]:
    """Yield events: start, then per round (round_start, learning x batches, retraining, round), then done."""
    validate(cfg)
    arms = arms or agent.all_arms()
    shift = SEED_BASE + cfg.seed * 100_000
    train0, held0, honest0 = (
        arms_race.TRAIN_SEED0 + shift,
        arms_race.CARTEL_HELD_SEED0 + shift,
        arms_race.HONEST_SEED0 + shift,
    )
    yield {
        "type": "start",
        "rounds": cfg.rounds,
        "tries": cfg.tries,
        "batch": BATCH,
        "heldout": cfg.heldout,
        "arms": len(arms),
    }
    default_rows = rows_fn([agent.default_params(held0 + i) for i in range(cfg.heldout)])
    honest_rows = rows_fn([arms_race.honest_params(honest0 + i) for i in range(cfg.heldout)])
    scale = max(a.overcharge for a in arms)
    for r in range(cfg.rounds):
        yield {"type": "round_start", "round": r + 1}
        pulls, wins, total = [0] * len(arms), [0] * len(arms), [0.0] * len(arms)
        collected, tried, evaded_n = [], 0, 0
        while tried < cfg.tries:
            picks = ucb_batch(pulls, total, scale, BATCH)
            params = [
                arms[k].params(train0 + r * arms_race.ROUND_STRIDE + tried + j)
                for j, k in enumerate(picks)
            ]
            rows = rows_fn(params)
            evaded = regulator.evaded(rows)
            collected.append(rows)
            for k, ok in zip(picks, evaded):
                pulls[k] += 1
                wins[k] += bool(ok)
                total[k] += agent.reward(arms[k], bool(ok))
            tried += len(picks)
            evaded_n += int(np.sum(evaded))
            best = _best(pulls, total)
            yield {
                "type": "learning",
                "round": r + 1,
                "tries_done": tried,
                "tries": cfg.tries,
                "evasion_so_far": evaded_n / tried,
                "best_arm": {"inflation": arms[best].inflation, "gap": arms[best].gap},
                "settings_tried": int(sum(1 for n in pulls if n)),
            }
        best = _best(pulls, total)
        best_rows = rows_fn([arms[best].params(held0 + i) for i in range(cfg.heldout)])
        before = _measure(regulator, best_rows, default_rows, honest_rows)
        yield {"type": "retraining", "round": r + 1}
        regulator.update(np.vstack(collected))
        after = _measure(regulator, best_rows, default_rows, honest_rows)
        yield {
            "type": "round",
            "round": r + 1,
            "best_arm": {"inflation": arms[best].inflation, "gap": arms[best].gap},
            "examples_added": int(sum(len(c) for c in collected)),
            "before": before,
            "after": after,
        }
    yield {"type": "done"}


def _best(pulls: list[int], total: list[float]) -> int:
    """The setting with the best mean reward among those tried at least 3 times (else among all tried)."""
    tried = [i for i, n in enumerate(pulls) if n]
    pulled = [i for i in tried if pulls[i] >= 3] or tried
    return max(pulled, key=lambda i: total[i] / max(pulls[i], 1))


def _measure(regulator: Regulator, best_rows, default_rows, honest_rows) -> dict:
    return {
        "learned_cartel_evasion": float(np.mean(regulator.evaded(best_rows))),
        "default_cartel_evasion": float(np.mean(regulator.evaded(default_rows))),
        "honest_no_alarm": float(np.mean(regulator.evaded(honest_rows))),
    }


# ---- the real pieces: market rows computed in worker processes ----

import os  # noqa: E402
from concurrent.futures import ProcessPoolExecutor  # noqa: E402

_POOL: ProcessPoolExecutor | None = None


def row_task(params: dict) -> np.ndarray:
    from aamas_upgrade.real import make_row

    return make_row(params)


def parallel_rows(params: list[dict]) -> np.ndarray:
    """Feature rows of many simulated markets, computed in parallel worker processes (about 0.2 s each alone)."""
    global _POOL
    if _POOL is None:
        _POOL = ProcessPoolExecutor(max_workers=max(2, min(12, (os.cpu_count() or 4) - 2)))
    return np.array(list(_POOL.map(row_task, params, chunksize=2)))
