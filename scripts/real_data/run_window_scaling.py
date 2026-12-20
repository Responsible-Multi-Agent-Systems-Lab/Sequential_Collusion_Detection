"""IMP-3: score the real tenders with shorter windows (see docs/experiment_log.md).

python scripts/real_data/run_window_scaling.py --seeds 0-2

Same pipeline as run_real_market_scoring.py with the window and step set on the command line. Ours use the IMP-2
pooled fits (mean tender AUC over seeds, seed-0 bootstrap); the nine published methods use the
tuning seed-0 fit as in LIT-3. Writes results/real/window_scaling_<W>.json.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json

import numpy as np

from bidrig.cli import parse_seeds, results_dir
from bidrig.datasets import load_table
from bidrig.detectors.published_methods import PUBLISHED_DETECTORS
from bidrig.metrics import auc, threshold_at_far
from bidrig.models import make_design
from bidrig.realeval import bootstrap_fold
from bidrig.realwin import DATASETS_USED, FAR, tender_window_index, window_features
from bidrig.retrain import OURS, pool

RESULTS = results_dir("real")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", default="0-2")
    ap.add_argument("--window", type=int, default=20)
    ap.add_argument("--stride", type=int, default=2)
    args = ap.parse_args()
    seeds = parse_seeds(args.seeds)
    tables = {s: (load_table(s, "tuning"), load_table(s, "tuning_sparse")) for s in seeds}
    calibs = {s: (load_table(s, "calib"), load_table(s, "calib_sparse")) for s in seeds}
    models = {}
    for s in seeds:
        tune = pool(*tables[s])
        for d in OURS:
            models[(d, s)] = make_design(d).fit(tune.X, tune.y)
    tune0, calib0 = load_table(0, "tuning"), load_table(0, "calib")
    pub = {d: make_design(d).fit(tune0.X, tune0.y) for d in PUBLISHED_DETECTORS}
    pub_thr = {d: threshold_at_far(pub[d].score(calib0.X), FAR) for d in pub}
    ours_thr = {
        (d, s): threshold_at_far(models[(d, s)].score(pool(*calibs[s]).X), FAR)
        for d in OURS
        for s in seeds
    }
    rng = np.random.default_rng(2026)
    out = {"window": args.window, "stride": args.stride, "seeds": list(seeds)}
    for name in DATASETS_USED:
        X, starts, lab = window_features(name, 6, args.window, args.stride)
        idx = tender_window_index(len(lab), starts, args.window)
        scores, thr, seed_auc = {}, {}, {}
        for d in OURS:
            seed_auc[d] = []
            for s in seeds:
                sc = models[(d, s)].score(X)[idx]
                seed_auc[d].append(float(auc(sc[lab == 1], sc[lab == 0])))
                if s == seeds[0]:
                    scores[d], thr[d] = sc, ours_thr[(d, s)]
        for d in pub:
            scores[d], thr[d] = pub[d].score(X)[idx], pub_thr[d]
        res = bootstrap_fold(scores, lab, thr, rng, 1000, [])
        out[name] = {
            "windows": len(starts),
            "missing_share": float(np.isnan(X).mean()),
            "ours_seed_auc": seed_auc,
            "seed0": res,
        }
        print(name, {d: round(float(np.mean(v)), 3) for d, v in seed_auc.items()}, flush=True)
    (RESULTS / f"window_scaling_{args.window}.json").write_text(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
