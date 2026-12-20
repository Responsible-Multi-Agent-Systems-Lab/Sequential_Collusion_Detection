"""An arms race between a learning cartel and a regulator that retrains (upgrade item 1).

Round r:
  1. The cartel agent (UCB1 over cover-bidding settings, see demo/backend/agent.py) learns against the
     CURRENT regulator: one fresh market per try, reward = overcharge if none of the four detectors alarms.
  2. The held-out check runs the cartel's chosen setting, the default cartel and honest markets (markets
     the agent never trained on) against the current regulator, and again after the update.
  3. The regulator observes the markets the cartel played this round (all of them, caught or not, as
     collusion examples), adds them to its training data, refits the four detectors and recalibrates the
     5 % false-alarm thresholds on the same honest calibration markets.

Two things keep the regulator honest: its thresholds are always re-set for 5 % false alarms per detector on
the fixed honest calibration split, and every round reports the false-alarm rate on fresh honest markets, so
a regulator that "wins" by alarming on everything shows up. The cartel's reward is the same stated proxy as
before (winner inflation if undetected). Simulated data only.

The market-and-regulator pieces are injected, so the loop is tested without the real detectors.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Protocol

import numpy as np

from demo.backend import agent

FAR = 0.05
HONEST_SEED0 = 60_000  # fresh honest held-out markets
CARTEL_HELD_SEED0 = 50_000  # fresh held-out cartel markets (the same seeds for every setting)
TRAIN_SEED0 = 10_000  # round r pulls use TRAIN_SEED0 + r * ROUND_STRIDE + try


ROUND_STRIDE = 1_000

Row = np.ndarray
MakeRow = Callable[[dict], Row]


class Regulator(Protocol):
    def evaded(self, rows: np.ndarray) -> np.ndarray:
        """True per row where none of the detectors alarms."""

    def update(self, new_collusive_rows: np.ndarray) -> None:
        """Add collusion examples, refit, recalibrate thresholds."""

    def snapshot(self) -> dict:
        """Small description of the current detectors (thresholds), for the log."""


def honest_params(seed: int) -> dict:
    return {
        "mechanism": "honest",
        "n_firms": agent.N_FIRMS,
        "n_tenders": agent.N_TENDERS,
        "seed": seed,
    }


def rates(reg: Regulator, rows: np.ndarray) -> float:
    """Share of rows where none of the detectors alarms."""
    return float(np.mean(reg.evaded(rows)))


WIDE_LEVELS = (0.05, 0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40)


def wide_arms() -> list[agent.Arm]:
    """An 8 x 8 grid that reaches 40 % for both knobs (the original grid stops at 25 %)."""
    return [agent.Arm(i, g) for i in WIDE_LEVELS for g in WIDE_LEVELS]


GRIDS = {"small": agent.all_arms, "wide": wide_arms}


@dataclass
class RaceConfig:
    rounds: int = 5
    pulls: int = 200
    n_heldout: int = 60
    explore: float = agent.EXPLORE
    grid: str = "small"
    seed_shift: int = (
        0  # added to every seed base; use multiples of 100_000 so repeats never overlap
    )


def run(
    make_row: MakeRow,
    regulator: Regulator,
    cfg: RaceConfig,
    log: Callable[[str], None] = lambda s: None,
) -> dict:
    """Run the race and return the full log (JSON-serialisable)."""
    if cfg.pulls > ROUND_STRIDE or TRAIN_SEED0 + cfg.rounds * ROUND_STRIDE > CARTEL_HELD_SEED0:
        raise ValueError(
            "too many rounds or tries: training markets would reach the held-out seed range"
        )
    if cfg.grid not in GRIDS:
        raise ValueError(f"unknown grid {cfg.grid!r}")
    arms = GRIDS[cfg.grid]()
    train0, held0, honest0 = (
        TRAIN_SEED0 + cfg.seed_shift,
        CARTEL_HELD_SEED0 + cfg.seed_shift,
        HONEST_SEED0 + cfg.seed_shift,
    )
    default_rows = np.array(
        [make_row(agent.default_params(held0 + i)) for i in range(cfg.n_heldout)]
    )
    honest_rows = np.array([make_row(honest_params(honest0 + i)) for i in range(cfg.n_heldout)])
    rounds = []
    for r in range(cfg.rounds):
        collected: list[Row] = []

        def evade(params: dict, reg=regulator) -> bool:
            row = make_row(params)
            collected.append(row)
            return bool(reg.evaded(row[None, :])[0])

        learned = agent.learn(
            evade, cfg.pulls, train0 + r * ROUND_STRIDE, arms, explore=cfg.explore
        )
        best = arms[learned["best"]]
        best_rows = np.array([make_row(best.params(held0 + i)) for i in range(cfg.n_heldout)])
        before = {
            "regulator": regulator.snapshot(),
            "learned_cartel_evasion": rates(regulator, best_rows),
            "default_cartel_evasion": rates(regulator, default_rows),
            "honest_no_alarm": rates(regulator, honest_rows),
        }
        regulator.update(np.array(collected))
        after = {
            "regulator": regulator.snapshot(),
            "learned_cartel_evasion": rates(regulator, best_rows),
            "default_cartel_evasion": rates(regulator, default_rows),
            "honest_no_alarm": rates(regulator, honest_rows),
        }
        rounds.append(
            {
                "round": r + 1,
                "best_arm": {
                    "inflation": best.inflation,
                    "gap": best.gap,
                    "overcharge": best.overcharge,
                },
                "arms": learned["arms"],
                "tries": len(learned["trajectory"]),
                "examples_added": len(collected),
                "vs_regulator_before_update": before,
                "vs_regulator_after_update": after,
            }
        )
        log(
            f"round {r + 1}: cartel {best.inflation:.2f}/{best.gap:.2f} evades "
            f"{before['learned_cartel_evasion']:.2f} -> {after['learned_cartel_evasion']:.2f} after the update; "
            f"honest no-alarm {before['honest_no_alarm']:.2f} -> {after['honest_no_alarm']:.2f}"
        )
    return {
        "config": {
            "rounds": cfg.rounds,
            "pulls": cfg.pulls,
            "n_heldout": cfg.n_heldout,
            "explore": cfg.explore,
            "far": FAR,
            "grid": cfg.grid,
            "n_arms": len(arms),
            "seed_shift": cfg.seed_shift,
        },
        "seeds": {
            "train_start": train0,
            "round_stride": ROUND_STRIDE,
            "cartel_held_out": held0,
            "honest_held_out": honest0,
        },
        "rounds": rounds,
    }


def summary(result: dict) -> list[dict]:
    """One row per round: the cartel's success before and after the update, the default cartel, honest markets."""
    out = []
    for r in result["rounds"]:
        b, a = r["vs_regulator_before_update"], r["vs_regulator_after_update"]
        out.append(
            {
                "round": r["round"],
                "cartel_evasion_vs_current": b["learned_cartel_evasion"],
                "cartel_evasion_after_update": a["learned_cartel_evasion"],
                "default_evasion_after_update": a["default_cartel_evasion"],
                "honest_no_alarm_after_update": a["honest_no_alarm"],
            }
        )
    return out


def wilson(p: float, n: int, z: float = 1.96) -> tuple[float, float]:
    """Wilson interval for a share p out of n (used to show how uncertain the held-out rates are)."""
    if n == 0:
        return (0.0, 1.0)
    d = 1 + z * z / n
    c = (p + z * z / (2 * n)) / d
    h = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (float(max(0.0, c - h)), float(min(1.0, c + h)))


__all__ = ["RaceConfig", "Regulator", "run", "summary", "wilson", "honest_params"]
