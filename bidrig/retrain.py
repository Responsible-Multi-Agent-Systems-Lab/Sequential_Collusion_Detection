"""Helpers for retraining our detectors on pooled simulated splits and checking the cost (IMP-2/4).

``pool`` concatenates feature tables; ``macro_lomo`` and ``fa_all`` are the guard checks: macro
leave-one-mechanism-out AUC on a target split and the highest honest-set false-alarm rate at the
5 % calibration threshold.
"""

import numpy as np

from bidrig.collusion import IN_SCOPE
from bidrig.datasets import FeatureTable
from bidrig.metrics import auc, threshold_at_far
from bidrig.models import make_design

OURS = (
    "full_signal_boosting",
    "single_null_boosting",
    "logistic_dependence",
    "bandit_selected_boosting",
)
FAR = 0.05


def pool(a: FeatureTable, b: FeatureTable) -> FeatureTable:
    return FeatureTable(
        *(np.concatenate([getattr(a, k), getattr(b, k)]) for k in a.__dataclass_fields__)
    )


def macro_lomo(design: str, tune: FeatureTable, target: FeatureTable) -> tuple[float, float]:
    """Macro LOMO AUC of ``design`` on ``target`` and the lowest per-mechanism AUC."""
    honest = target.set_name.astype(str)
    is_h = np.array([s.startswith("honest@") for s in honest])
    aucs = []
    for m in IN_SCOPE:
        model = make_design(design).fit(tune.X[tune.mechanism != m], tune.y[tune.mechanism != m])
        s = model.score(target.X)
        aucs.append(auc(s[target.mechanism == m], s[is_h]))
    return float(np.mean(aucs)), float(min(aucs))


def fa_all(design: str, tune: FeatureTable, calib: FeatureTable, target: FeatureTable) -> float:
    """Highest false-alarm rate over the honest sets of ``target`` at the calib 5 % threshold."""
    model = make_design(design).fit(tune.X, tune.y)
    thr = threshold_at_far(model.score(calib.X), FAR)
    names = target.set_name.astype(str)
    rates = [
        float(np.mean(model.score(target.X)[names == n] > thr))
        for n in sorted(set(names))
        if n.startswith("honest@")
    ]
    return max(rates)
