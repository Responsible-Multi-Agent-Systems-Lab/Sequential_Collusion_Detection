"""IMP-4: detectors trained with Italy-style and Japan-style simulated markets.

python scripts/retraining/run_rule_training.py --stage build  --seeds 0-1
python scripts/retraining/run_rule_training.py --stage guard  --seeds 0-1
python scripts/retraining/run_rule_training.py --stage real   --seeds 0-1     (only if the guard holds)

``pooled`` fits on ``tuning`` + ``tuning_sparse`` (IMP-2); ``rules`` adds ``tuning_italy`` and
``tuning_japan`` (half-size splits). Never touches the test split. See docs/experiment_log.md.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json
from functools import reduce

import numpy as np

from bidrig.cli import parse_seeds, results_dir
from bidrig.datasets import load_table
from bidrig.metrics import auc, threshold_at_far
from bidrig.models import make_design
from bidrig.realeval import bootstrap_fold
from bidrig.realwin import DATASETS_USED, tender_window_index, window_features
from bidrig.retrain import OURS, fa_all, macro_lomo, pool

RESULTS = results_dir("retraining")

SCALE = 0.5
FAR = 0.05
RULES = ("italy", "japan")


def tables(seed: int, role: str, variant: str):
    parts = [load_table(seed, role), load_table(seed, f"{role}_sparse")]
    if variant == "rules":
        parts += [load_table(seed, f"{role}_{r}", SCALE) for r in RULES]
    return reduce(pool, parts)


def build(seeds):
    for seed in seeds:
        for role in ("tuning", "calib", "validation"):
            for r in RULES:
                load_table(seed, f"{role}_{r}", SCALE)
                print("built", seed, role, r, flush=True)


def guard(seeds):
    out = {}
    for seed in seeds:
        val = {
            "dense": load_table(seed, "validation"),
            "sparse": load_table(seed, "validation_sparse"),
            **{r: load_table(seed, f"validation_{r}", SCALE) for r in RULES},
        }
        for d in OURS:
            for variant in ("pooled", "rules"):
                tune, calib = tables(seed, "tuning", variant), tables(seed, "calib", variant)
                row = {"seed": seed}
                for name, target in val.items():
                    m, worst = macro_lomo(d, tune, target)
                    row[f"{name}_macro_auc"] = m
                    row[f"{name}_worst"] = worst
                    row[f"{name}_max_fa"] = fa_all(d, tune, calib, target)
                out.setdefault(d, {}).setdefault(variant, []).append(row)
                print(seed, d, variant, row, flush=True)
    return out


def real(seeds):
    results, rng = {}, np.random.default_rng(2026)
    for ds in DATASETS_USED:
        X, starts, lab = window_features(ds, 6)
        idx = tender_window_index(len(lab), starts)
        scores, thr, per_seed = {}, {}, {}
        for d in OURS:
            for variant in ("pooled", "rules"):
                aucs = []
                for seed in seeds:
                    tune, calib = tables(seed, "tuning", variant), tables(seed, "calib", variant)
                    model = make_design(d).fit(tune.X, tune.y)
                    s = model.score(X)[idx]
                    aucs.append(float(auc(s[lab == 1], s[lab == 0])))
                    if seed == seeds[0]:
                        scores[f"{d}|{variant}"] = s
                        thr[f"{d}|{variant}"] = threshold_at_far(model.score(calib.X), FAR)
                per_seed[f"{d}|{variant}"] = aucs
        pairs = [(f"{d}|rules", f"{d}|pooled") for d in OURS]
        results[ds] = {
            "seed_auc": per_seed,
            "seed0": bootstrap_fold(scores, lab, thr, rng, 1000, pairs),
        }
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", choices=("build", "guard", "real"), required=True)
    ap.add_argument("--seeds", default="0-1")
    args = ap.parse_args()
    seeds = parse_seeds(args.seeds)
    if args.stage == "build":
        return build(seeds)
    out = guard(seeds) if args.stage == "guard" else real(seeds)
    (RESULTS / f"rule_training_{args.stage}.json").write_text(json.dumps(out, indent=1))
    print("done")


if __name__ == "__main__":
    main()
