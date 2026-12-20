"""Run the buyer-side study for all three auction rules and write aamas_upgrade/results/buyer_rules.json.

python aamas_upgrade/run_buyer.py

About one minute per rule (60 markets each, every market scored by our four detectors).
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import json
import time

from aamas_upgrade.backend import app as upgrade
from bidrig.simulator import RULES

OUT = Path(__file__).resolve().parent / "results" / "buyer_rules.json"


def main():
    t0 = time.time()
    out = {}
    for rule in RULES:
        out[rule] = upgrade.run_buyer(rule)
        print(f"[{time.time() - t0:4.0f}s] {rule}", flush=True)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
