"""Combine repeated arms-race runs (different seeds, two grids) into one table.

python aamas_upgrade/aggregate_repeats.py

Reads results/repeats/<grid>_s<k>.json and writes results/arms_race_repeats.json. Nothing is dropped: every
run found is included, and the spread (min and max over runs) is reported next to the mean so a single lucky
run cannot be mistaken for the result.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

HERE = Path(__file__).resolve().parent
REPEATS = HERE / "results" / "repeats"
OUT = HERE / "results" / "arms_race_repeats.json"
EDGE_TOL = 1e-9


def per_run(result: dict) -> dict:
    """The numbers one run contributes: the first round (the original regulator), the last round, and the
    mean over rounds 2 and later (the retrained regulators)."""
    rounds = result["rounds"]
    first, last = rounds[0], rounds[-1]
    later = rounds[1:] or rounds

    def after(r, k):
        return r["vs_regulator_after_update"][k]

    top = max(float(a["inflation"]) for a in result["rounds"][-1]["arms"])
    top_gap = max(float(a["gap"]) for a in result["rounds"][-1]["arms"])
    best = last["best_arm"]
    return {
        "grid": result["config"].get("grid", "small"),
        "seed_shift": result["config"].get("seed_shift", 0),
        "rounds": len(rounds),
        "evasion_vs_original": first["vs_regulator_before_update"]["learned_cartel_evasion"],
        "evasion_after_first_update": after(first, "learned_cartel_evasion"),
        "evasion_after_last_update": after(last, "learned_cartel_evasion"),
        "evasion_mean_rounds_2_on": float(
            np.mean([after(r, "learned_cartel_evasion") for r in later])
        ),
        "default_after_last": after(last, "default_cartel_evasion"),
        "honest_quiet_first": first["vs_regulator_before_update"]["honest_no_alarm"],
        "honest_quiet_last": after(last, "honest_no_alarm"),
        "best_inflation_last": best["inflation"],
        "best_gap_last": best["gap"],
        "best_on_grid_edge": bool(
            abs(best["inflation"] - top) < EDGE_TOL or abs(best["gap"] - top_gap) < EDGE_TOL
        ),
        "n_heldout": result["config"]["n_heldout"],
    }


def spread(values: list[float]) -> dict:
    v = np.asarray(values, dtype=float)
    return {
        "mean": float(v.mean()),
        "min": float(v.min()),
        "max": float(v.max()),
        "sd": float(v.std(ddof=1)) if len(v) > 1 else None,
    }


FIELDS = (
    "evasion_vs_original",
    "evasion_after_first_update",
    "evasion_after_last_update",
    "evasion_mean_rounds_2_on",
    "default_after_last",
    "honest_quiet_first",
    "honest_quiet_last",
)


def aggregate(results: list[dict]) -> dict:
    """Group runs by grid; per grid report the runs and the spread of each number over runs."""
    runs = [per_run(r) for r in results]
    out: dict = {"grids": {}}
    for grid in sorted({r["grid"] for r in runs}):
        mine = [r for r in runs if r["grid"] == grid]
        out["grids"][grid] = {
            "n_runs": len(mine),
            "runs": mine,
            "spread": {f: spread([r[f] for r in mine]) for f in FIELDS},
            "runs_best_on_grid_edge": int(sum(r["best_on_grid_edge"] for r in mine)),
        }
    return out


def load(directory: Path = REPEATS) -> list[dict]:
    return [json.loads(p.read_text(encoding="utf-8")) for p in sorted(directory.glob("*_s*.json"))]


def main():
    results = load()
    if not results:
        raise SystemExit(f"no runs found in {REPEATS}")
    agg = aggregate(results)
    OUT.write_text(json.dumps(agg, indent=1), encoding="utf-8")
    for grid, g in agg["grids"].items():
        print(
            f"grid {grid}: {g['n_runs']} runs, best setting on the grid edge in {g['runs_best_on_grid_edge']}"
        )
        for f, s in g["spread"].items():
            print(f"  {f:28s} mean {s['mean']:.2f}  min {s['min']:.2f}  max {s['max']:.2f}")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
