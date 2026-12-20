"""Run the defection study and write aamas_upgrade/results/defection.json.

python aamas_upgrade/run_defection.py [--episodes 500] [--eval 60] [--seeds 3]

For two cartel sizes (4 of 12 firms, and all 12) and three enforcement lengths (0, 3 and 10 tenders of price
war after a defection), three independent learning runs each are trained on fresh markets and then evaluated
greedily on 60 other fresh markets against our four detectors. Two baselines per size use the same markets:
the imposed cartel (everyone always complies) and no cartel (everyone always bids honestly).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import argparse
import json
import time

import numpy as np

from aamas_upgrade import defect
from demo.backend import service

OUT = Path(__file__).resolve().parent / "results" / "defection.json"
SIZES = (4, 12)
PUNISH = (0, 3, 10)


def make_alarm(store):
    def alarm(m) -> bool:
        bids = [[None if np.isnan(x) else float(x) for x in row] for row in m.bids]
        res = service.score(
            {"bids": bids, "estimate": [float(x) for x in m.estimate], "seed": 0},
            store,
            checkpoints=False,
        )["final"]
        return any(res[d]["alarm"] for d in service.OURS)

    return alarm


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--episodes", type=int, default=500)
    ap.add_argument("--eval", type=int, default=60)
    ap.add_argument("--seeds", type=int, default=3)
    args = ap.parse_args()
    t0 = time.time()
    alarm = make_alarm(service.get_store())
    out = {
        "config": {
            "episodes": args.episodes,
            "eval": args.eval,
            "seeds": args.seeds,
            "sizes": SIZES,
            "punish": PUNISH,
        },
        "baselines": {},
        "runs": [],
    }
    for size in SIZES:
        for policy in ("comply", "honest"):
            mech = defect.LearningCartel(0, size=size, policy=policy, learn=False)
            out["baselines"][f"{policy}_{size}"] = defect.evaluate(mech, args.eval, alarm)
            print(f"[{time.time() - t0:4.0f}s] baseline {policy} size {size}", flush=True)
        for punish in PUNISH:
            for seed in range(args.seeds):
                mech = defect.train(punish, args.episodes, seed=seed, size=size)
                r = defect.evaluate(mech, args.eval, alarm)
                r.update(size=size, punish=punish, seed=seed)
                out["runs"].append(r)
                print(
                    f"[{time.time() - t0:4.0f}s] size {size} punish {punish} seed {seed}: "
                    f"defect {r['defection_rate']:.2f} war {r['war_share']:.2f} price {r['price']:.3f} "
                    f"alarm {r['alarm_rate']:.2f}",
                    flush=True,
                )
    out["seconds"] = round(time.time() - t0)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
