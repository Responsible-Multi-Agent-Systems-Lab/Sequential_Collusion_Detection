"""IMP-6: per-tender detector trained on simulated per-tender labels (docs/experiment_log.md).

python scripts/retraining/run_tender_detector.py --stage sim  --seeds 0-1
python scripts/retraining/run_tender_detector.py --stage real --seeds 0-1

Rows are tenders of simulated markets; the label is ``Market.active`` (the cartel acted in this
tender). Features are the seven literature screens of the tender's own bids, percentile-scaled
within the market (real data: within the dataset). Stage ``sim`` compares logistic regression and
the repository GBM by simulated validation tender-level macro leave-one-mechanism-out AUC and
stores the winner; stage ``real`` scores the real tenders once with the winner. The spread
screen alone is reported for reference. Never touches the test split.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json
import warnings
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression

from bidrig.cli import parse_seeds, results_dir
from bidrig.collusion import IN_SCOPE
from bidrig.datasets import CACHE_DIR, SetSpec, generate_market, split_sets
from bidrig.detectors.config import GBM_PARAMS
from bidrig.features import tender_screens
from bidrig.metrics import auc
from bidrig.realdata import load
from bidrig.realeval import SCREEN_NAMES, bootstrap_fold, percentile, tender_matrix

RESULTS = results_dir("retraining")

TRAIN = (("tuning", 1.0), ("tuning_sparse", 1.0), ("tuning_italy", 0.5), ("tuning_japan", 0.5))
VALID = (
    ("validation", 1.0),
    ("validation_sparse", 1.0),
    ("validation_italy", 0.5),
    ("validation_japan", 0.5),
)
DATASETS = ("brazil", "italy", "japan")


def screen_matrix(bids: np.ndarray) -> np.ndarray:
    """(T, 7) percentile-scaled screens of each tender's own bids."""
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        s = tender_screens(bids)
    return np.column_stack([percentile(s[k]) for k in SCREEN_NAMES])


def market_rows(args):
    seed, split, s, i = args
    m = generate_market(seed, split, s, i)
    return screen_matrix(m.bids), m.active.astype(int), s.name, s.mechanism


def rows(seed: int, split: str, scale: float, workers: int = 6):
    path = CACHE_DIR / f"tender_v1_s{seed}_{split}_x{scale:g}.npz"
    if path.exists():
        d = np.load(path, allow_pickle=False)
        return d["X"], d["y"], d["set"], d["mech"]
    sets: list[SetSpec] = split_sets(split, scale)
    jobs = [(seed, split, s, i) for s in sets for i in range(s.count)]
    with ProcessPoolExecutor(max_workers=workers) as ex:
        out = list(ex.map(market_rows, jobs, chunksize=16))
    X = np.concatenate([o[0] for o in out])
    y = np.concatenate([o[1] for o in out])
    names = np.concatenate([[o[2]] * len(o[1]) for o in out])
    mech = np.concatenate([[o[3]] * len(o[1]) for o in out])
    CACHE_DIR.mkdir(exist_ok=True)
    np.savez(path, X=X, y=y, set=names, mech=mech)
    return X, y, names, mech


def stack(seeds, splits):
    parts = [rows(s, sp, sc) for s in seeds for sp, sc in splits]
    return tuple(np.concatenate([p[k] for p in parts]) for k in range(4))


def build(kind: str):
    if kind == "logistic":
        return LogisticRegression(C=1.0, max_iter=500)
    return HistGradientBoostingClassifier(**GBM_PARAMS)


def fit(kind: str, X, y):
    return build(kind).fit(np.where(np.isfinite(X), X, 0.5), y)


def score(model, X):
    return model.predict_proba(np.where(np.isfinite(X), X, 0.5))[:, 1]


def macro_lomo(kind, train, target):
    X, y, _, mech = train
    Xv, yv, setv, mechv = target
    honest = np.array([s.startswith("honest@") for s in setv])
    aucs = []
    for m in IN_SCOPE:
        model = fit(kind, X[mech != m], y[mech != m])
        sc = score(model, Xv)
        pos = (mechv == m) & (yv == 1)
        aucs.append(auc(sc[pos], sc[honest]))
    return float(np.mean(aucs))


def sim(seeds):
    train = stack(seeds, TRAIN)
    out = {}
    for kind in ("logistic", "gbm"):
        out[kind] = {sp: macro_lomo(kind, train, rows(seeds[0], sp, sc)) for sp, sc in VALID}
        out[kind]["mean"] = float(np.mean(list(out[kind].values())))
        print(kind, out[kind], flush=True)
    out["chosen"] = max(("logistic", "gbm"), key=lambda k: out[k]["mean"])
    return out


def real(seeds):
    chosen = json.loads((RESULTS / "tender_detector_sim.json").read_text())["chosen"]
    train = stack(seeds, TRAIN)
    model = fit(chosen, train[0], train[1])
    rng = np.random.default_rng(2026)
    results = {"chosen": chosen}
    for ds in DATASETS:
        bids, _, lab, _, _ = tender_matrix(load(ds))
        X = screen_matrix(bids)
        cv = X[:, 0]
        scores = {
            "tender_detector": score(model, X),
            # low spread is suspicious, the direction simulated cartels also show
            "screen_cv": -np.where(np.isfinite(cv), cv, np.nanmedian(cv)),
        }
        thr = {k: float(np.quantile(v, 0.95)) for k, v in scores.items()}  # alarm on the top 5 %
        res = bootstrap_fold(scores, lab, thr, rng, 1000, [("tender_detector", "screen_cv")])
        results[ds] = res
        print(ds, {k: round(res[k]["auc"]["point"], 3) for k in scores}, flush=True)
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--stage", choices=("sim", "real"), required=True)
    ap.add_argument("--seeds", default="0-1")
    args = ap.parse_args()
    seeds = parse_seeds(args.seeds)
    out = sim(seeds) if args.stage == "sim" else real(seeds)
    (RESULTS / f"tender_detector_{args.stage}.json").write_text(json.dumps(out, indent=1))
    print("done")


if __name__ == "__main__":
    main()
