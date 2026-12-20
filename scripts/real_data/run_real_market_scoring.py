"""Score the simulator-trained detectors on the real Japan / Italy / Brazil tenders.

python scripts/real_data/run_real_market_scoring.py --note "approved by user <date>"

Design (docs/experiment_log.md, LIT-3). Every detector is fitted on the simulated tuning split
(seed 0, fold ``all``) and its 5 % false-alarm threshold set on the simulated calib split. For each
real dataset, sliding windows of WINDOW consecutive tenders (step STRIDE, all firms in the window)
are turned into market features and scored. A tender takes the score of the window centred
nearest to it. Metrics are tender-level against the paper's tender label, with the block
bootstrap of ``bidrig.realeval``. No real label is used for fitting. The simulator markets have
10-22 firms and 20-60 tenders; real windows have far more firms, so this is a distribution
shift, and the share of missing features is reported.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json
import time

import numpy as np

from bidrig.cli import results_dir
from bidrig.datasets import load_table
from bidrig.detectors.published_methods import PUBLISHED_DETECTORS
from bidrig.metrics import threshold_at_far
from bidrig.models import make_design
from bidrig.realeval import bootstrap_fold
from bidrig.realwin import (
    DATASETS_USED,
    FAR,
    SIM_SEED,
    STRIDE,
    WINDOW,
    tender_window_index,
    window_features,
)
from bidrig.retrain import OURS

RESULTS = results_dir("real")

DESIGNS = OURS + tuple(PUBLISHED_DETECTORS)
REFERENCE = "full_signal_boosting"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--note", required=True)
    ap.add_argument("--n-boot", type=int, default=1000)
    ap.add_argument("--workers", type=int, default=6)
    args = ap.parse_args()
    t0 = time.time()
    tune = load_table(SIM_SEED, "tuning")
    calib = load_table(SIM_SEED, "calib")
    models, thr = {}, {}
    for d in DESIGNS:
        models[d] = make_design(d).fit(tune.X, tune.y)
        thr[d] = threshold_at_far(models[d].score(calib.X), FAR)
    print(f"fitted {len(DESIGNS)} detectors in {time.time() - t0:.0f}s", flush=True)
    rng = np.random.default_rng(2026)
    results, info = {}, {}
    for name in DATASETS_USED:
        X, starts, lab = window_features(name, args.workers)
        idx = tender_window_index(len(lab), starts)
        info[name] = {
            "windows": len(starts),
            "tenders": int(len(lab)),
            "positives": int(lab.sum()),
            "missing_share": float(np.isnan(X).mean()),
            "median_firms_note": "all firms bidding in the 30-tender window",
        }
        scores = {d: models[d].score(X)[idx] for d in DESIGNS}
        pairs = [(REFERENCE, d) for d in DESIGNS if d != REFERENCE]
        results[name] = bootstrap_fold(scores, lab, thr, rng, args.n_boot, pairs)
        print(f"{name} done at {time.time() - t0:.0f}s", flush=True)
    out = {
        "note": args.note,
        "window": WINDOW,
        "stride": STRIDE,
        "sim_seed": SIM_SEED,
        "n_boot": args.n_boot,
        "info": info,
        "seconds": round(time.time() - t0),
        "results": results,
    }
    (RESULTS / "real_market_scoring_1.json").write_text(json.dumps(out, indent=1))
    f = lambda m: f"{m['point']:.3f} [{m['ci'][0]:.3f}, {m['ci'][1]:.3f}]"  # noqa: E731
    md = ["# Simulator-trained detectors on real data (windowed markets)", "", f"note: {args.note}"]
    md += [f"window {WINDOW}, stride {STRIDE}, simulator seed {SIM_SEED}", ""]
    for name, res in results.items():
        i = info[name]
        md += [
            f"## {name}: {i['tenders']} tenders, {i['positives']} collusive, {i['windows']} windows, "
            f"{i['missing_share']:.0%} of feature cells missing",
            "",
            "| detector | AUC | prec@10% | TPR@5%FA | FA |",
            "|---|---|---|---|---|",
        ]
        for d in sorted(DESIGNS, key=lambda x: -res[x]["auc"]["point"]):
            r = res[d]
            md.append(f"| {d} | {f(r['auc'])} | {f(r['prec10'])} | {f(r['tpr'])} | {f(r['fa'])} |")
        md.append("")
    (RESULTS / "real_market_scoring_1.md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md))


if __name__ == "__main__":
    main()
