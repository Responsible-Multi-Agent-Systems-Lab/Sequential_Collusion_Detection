"""Literature detectors on the real Japan / Italy / Brazil tenders (leave-one-dataset-out).

python scripts/real_data/run_real_literature.py --note "approved by user <date>"

Same protocol, features, labels and metrics as scripts/run_real_lodo.py (run 1); the table adds
two unsupervised detectors on the tender screens (mixture cluster and isolation forest, ideas of
Silveira et al. 2022 and of generic anomaly detection). Benford, the randomisation group test,
the co-bidding network and the sequential statistic are not defined for one tender's few bids
and are not run. Fitting uses no labels. Writes results/real/real_literature_<n>.{json,md}.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json
import time

import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.mixture import GaussianMixture

from bidrig.cli import results_dir
from bidrig.metrics import threshold_at_far
from bidrig.realdata import load
from bidrig.realeval import (
    FAR,
    SCREEN_FEATURES,
    bootstrap_fold,
    concat,
    dataset_table,
    fit_score,
)

RESULTS = results_dir("real")

DATASETS_USED = ("brazil", "italy", "japan")
SUPERVISED = ("real_lit_gbm", "single:scr_cv", "single:scr_rd")
UNSUPERVISED = ("pub:mixture_cluster", "pub:isolation_forest")
SCREEN_COLS = list(range(len(SCREEN_FEATURES) - 1))  # the seven screens, without log n bids


def unsupervised_score(design: str, train: dict, test: dict):
    """Fit on the training datasets' screens without labels; threshold from their honest rows."""
    Xtr, Xte = train["X"][:, SCREEN_COLS], test["X"][:, SCREEN_COLS]
    med = np.nan_to_num(np.nanmedian(Xtr, axis=0), nan=0.5)
    Xtr, Xte = np.where(np.isfinite(Xtr), Xtr, med), np.where(np.isfinite(Xte), Xte, med)
    if design == "pub:mixture_cluster":
        gm = GaussianMixture(3, covariance_type="full", random_state=0).fit(Xtr)
        target = int(np.argmin(gm.means_[:, 0]))  # lowest mean CV
        score = lambda Z: gm.predict_proba(Z)[:, target]  # noqa: E731
    else:
        forest = IsolationForest(n_estimators=200, random_state=0).fit(Xtr)
        score = lambda Z: -forest.score_samples(Z)  # noqa: E731
    return score(Xte), threshold_at_far(score(Xtr)[train["y"] == 0], FAR)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--note", required=True)
    ap.add_argument("--n-boot", type=int, default=1000)
    args = ap.parse_args()
    t0 = time.time()
    tables = {name: dataset_table(load(name)) for name in DATASETS_USED}
    designs = list(SUPERVISED) + list(UNSUPERVISED)
    rng = np.random.default_rng(2026)
    results = {}
    for held in sorted(tables):
        train = concat([tables[k] for k in sorted(tables) if k != held])
        test = tables[held]
        scores, thr = {}, {}
        for d in SUPERVISED:
            scores[d], thr[d] = fit_score(d, train, test)
        for d in UNSUPERVISED:
            scores[d], thr[d] = unsupervised_score(d, train, test)
        pairs = [("real_lit_gbm", d) for d in designs if d != "real_lit_gbm"]
        results[held] = bootstrap_fold(scores, test["y"], thr, rng, args.n_boot, pairs)
    n = len(list(RESULTS.glob("real_literature_*.json"))) + 1
    out = {
        "run": n,
        "note": args.note,
        "n_boot": args.n_boot,
        "tenders": {k: int(len(v["y"])) for k, v in tables.items()},
        "positives": {k: int(v["y"].sum()) for k, v in tables.items()},
        "seconds": round(time.time() - t0),
        "results": results,
    }
    (RESULTS / f"real_literature_{n}.json").write_text(json.dumps(out, indent=1))
    f = lambda m: f"{m['point']:.3f} [{m['ci'][0]:.3f}, {m['ci'][1]:.3f}]"  # noqa: E731
    md = [f"# Literature detectors on real data, LODO run {n}", "", f"note: {args.note}", ""]
    for held, res in results.items():
        md += [
            f"## held out: {held} ({out['tenders'][held]} tenders, {out['positives'][held]} collusive)",
            "",
            "| design | AUC | prec@10% | TPR@5%FA | FA | base |",
            "|---|---|---|---|---|---|",
        ]
        for d in designs:
            r = res[d]
            md.append(
                f"| {d} | {f(r['auc'])} | {f(r['prec10'])} | {f(r['tpr'])} | {f(r['fa'])} | "
                f"{r['auc']['point'] and tables[held]['y'].mean():.3f} |"
            )
        md += ["", "| paired AUC difference to real_lit_gbm | value [95% CI] |", "|---|---|"]
        md += [f"| {k} | {f(v)} |" for k, v in res.items() if "-" in k and k.startswith("real_lit")]
        md.append("")
    (RESULTS / f"real_literature_{n}.md").write_text("\n".join(md), encoding="utf-8")
    print("\n".join(md))


if __name__ == "__main__":
    main()
