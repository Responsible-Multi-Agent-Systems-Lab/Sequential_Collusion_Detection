"""Run the arms race against the real detectors and write aamas_upgrade/results/arms_race.json.

python aamas_upgrade/run_arms_race.py [--rounds 5] [--pulls 200] [--heldout 60] [--grid small|wide] [--seed-shift 0] [--out path]

About 15 minutes at the defaults (every market costs about 0.4 s of feature extraction). Needs the cached
tuning and calib features of seed 0. The cartel's markets, the held-out markets and the honest markets use
disjoint seed ranges (see arms_race.py), and every round reports honest-market no-alarm rates so a regulator
that only wins by alarming on everything is visible.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import argparse
import json
import time

from aamas_upgrade import arms_race
from aamas_upgrade.real import RealRegulator, make_row

OUT = Path(__file__).resolve().parent / "results" / "arms_race.json"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=5)
    ap.add_argument("--pulls", type=int, default=200)
    ap.add_argument("--heldout", type=int, default=60)
    ap.add_argument("--grid", choices=sorted(arms_race.GRIDS), default="small")
    ap.add_argument("--seed-shift", type=int, default=0)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    t0 = time.time()
    cfg = arms_race.RaceConfig(
        rounds=args.rounds,
        pulls=args.pulls,
        n_heldout=args.heldout,
        grid=args.grid,
        seed_shift=args.seed_shift,
    )
    result = arms_race.run(
        make_row,
        RealRegulator.from_tables(0),
        cfg,
        log=lambda s: print(f"[{time.time() - t0:5.0f}s] {s}", flush=True),
    )
    result["seconds"] = round(time.time() - t0)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, indent=1), encoding="utf-8")
    for row in arms_race.summary(result):
        print(row)
    print("wrote", args.out)


if __name__ == "__main__":
    main()
