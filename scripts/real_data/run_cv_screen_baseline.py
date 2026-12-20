"""IMP-7: the credited CV-screen baseline on the three real datasets (no fitting, no tuning).

python scripts/real_data/run_cv_screen_baseline.py

Scores every real tender with ``bidrig.tender_screen.cv_screen_scores`` (a published screen, not
one of our detectors) and reports tender AUC with the block bootstrap of ``bidrig.realeval``. The
alarm threshold is the top 5 % of scores in the dataset. Writes
results/real/cv_screen_baseline.{json,md}.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import json

import numpy as np

from bidrig.cli import results_dir
from bidrig.realdata import load
from bidrig.realeval import bootstrap_fold, tender_matrix
from bidrig.realwin import DATASETS_USED
from bidrig.tender_screen import cv_screen_scores

RESULTS = results_dir("real")


def main():
    rng = np.random.default_rng(2026)
    results = {}
    for ds in DATASETS_USED:
        bids, _, lab, _, _ = tender_matrix(load(ds))
        s = cv_screen_scores(bids)
        thr = {"cv_screen": float(np.quantile(s, 0.95))}
        results[ds] = bootstrap_fold({"cv_screen": s}, lab, thr, rng, 1000)["cv_screen"]
    (RESULTS / "cv_screen_baseline.json").write_text(json.dumps(results, indent=1))
    f = lambda m: f"{m['point']:.3f} [{m['ci'][0]:.3f}, {m['ci'][1]:.3f}]"  # noqa: E731
    md = ["# CV screen on the real tenders (credited literature baseline)", ""]
    md += ["| dataset | AUC | prec@10% | TPR at top-5% alarm |", "|---|---|---|---|"]
    md += [
        f"| {d} | {f(r['auc'])} | {f(r['prec10'])} | {f(r['tpr'])} |" for d, r in results.items()
    ]
    (RESULTS / "cv_screen_baseline.md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md))


if __name__ == "__main__":
    main()
