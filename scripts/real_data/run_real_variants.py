"""IMP-1: variants of our detectors on the real windows (docs/experiment_log.md, IMP-1).

python scripts/real_data/run_real_variants.py --note "approved by user <date>"

Reuses the cached window features of scripts/real_data/run_real_market_scoring.py. VA maps every real feature,
within its dataset, onto the simulated tuning distribution by rank (label-free); VB fuses the
detector with the variance screen (``ens:*``). All variants are reported; paired AUC differences
are to the same detector without the change and to ``pub:variance_screen``.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json

import numpy as np
from scipy.stats import rankdata

from bidrig.cli import results_dir
from bidrig.datasets import load_table
from bidrig.metrics import threshold_at_far
from bidrig.models import make_design
from bidrig.realeval import bootstrap_fold
from bidrig.realwin import DATASETS_USED, FAR, SIM_SEED, tender_window_index, window_features
from bidrig.retrain import OURS

RESULTS = results_dir("real")

SCREEN = "pub:variance_screen"


def quantile_map(X: np.ndarray, sim: np.ndarray) -> np.ndarray:
    out = np.full(X.shape, np.nan)
    for j in range(X.shape[1]):
        ok = np.isfinite(X[:, j])
        ref = sim[np.isfinite(sim[:, j]), j]
        if ok.any() and ref.size:
            out[ok, j] = np.quantile(ref, rankdata(X[ok, j]) / (ok.sum() + 1))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--note", required=True)
    ap.add_argument("--n-boot", type=int, default=1000)
    args = ap.parse_args()
    tune, calib = load_table(SIM_SEED, "tuning"), load_table(SIM_SEED, "calib")
    base = list(OURS) + [SCREEN]
    names = base + [f"ens:{b}+cv" for b in OURS]
    models = {d: make_design(d).fit(tune.X, tune.y) for d in names}
    thr = {d: threshold_at_far(models[d].score(calib.X), FAR) for d in names}
    rng = np.random.default_rng(2026)
    results = {}
    for ds in DATASETS_USED:
        X, starts, lab = window_features(ds, 6)
        idx = tender_window_index(len(lab), starts)
        Xq = quantile_map(X, tune.X)
        scores, t = {}, {}
        for d in names:
            scores[d], t[d] = models[d].score(X)[idx], thr[d]
            scores[f"{d}|VA"], t[f"{d}|VA"] = models[d].score(Xq)[idx], thr[d]
        pairs = [(v, d) for d in OURS for v in (f"{d}|VA", f"ens:{d}+cv", f"ens:{d}+cv|VA")]
        pairs += [(v, SCREEN) for d in OURS for v in (f"ens:{d}+cv", f"ens:{d}+cv|VA", f"{d}|VA")]
        results[ds] = bootstrap_fold(scores, lab, t, rng, args.n_boot, pairs)
    (RESULTS / "real_variants_1.json").write_text(
        json.dumps({"note": args.note, "results": results}, indent=1)
    )
    f = lambda m: f"{m['point']:.3f} [{m['ci'][0]:.3f}, {m['ci'][1]:.3f}]"  # noqa: E731
    md = ["# IMP-1: variants of our detectors on real windows", "", f"note: {args.note}", ""]
    for ds, res in results.items():
        md += [f"## {ds}", "", "| detector | AUC |", "|---|---|"]
        designs = [k for k in res if "-" not in k]
        for d in sorted(designs, key=lambda k: -res[k]["auc"]["point"]):
            md.append(f"| {d} | {f(res[d]['auc'])} |")
        md += ["", "| paired AUC difference (a-b) | value [95% CI] |", "|---|---|"]
        md += [f"| {k} | {f(v)} |" for k, v in res.items() if "-" in k]
        md.append("")
    (RESULTS / "real_variants_1.md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md))


if __name__ == "__main__":
    main()
