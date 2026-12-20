"""Pre-score the real windows the "Real tenders" menu offers as quick picks (most and least labelled-collusive window
per country), so they replay at once. Other windows are scored on first play (about a minute) and cached too.

python aamas_upgrade/run_real_cache.py        # about 5 minutes; writes aamas_upgrade/cache_real/ (derived scores, gitignored)
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import time

from aamas_upgrade import real_tenders as rt
from aamas_upgrade.backend import app as backend


def picks(summary: dict) -> dict:
    """Per country: the window with the highest and the one with the lowest labelled-collusive share (first on ties)."""
    out = {}
    for c, v in summary.items():
        share = v["window_collusive_share"]
        out[c] = {
            "most": v["window_starts"][share.index(max(share))],
            "least": v["window_starts"][share.index(min(share))],
        }
    return out


def main():
    t0 = time.time()
    for c, p in picks(rt.summary()).items():
        for kind, start in p.items():
            w = rt.window_market(c, start)
            n = sum(1 for _ in backend.real_events({**w["scoring"], "country": c}))
            print(
                f"[{time.time() - t0:4.0f}s] {c} {kind} window start {start}: {n} events",
                flush=True,
            )


if __name__ == "__main__":
    main()
