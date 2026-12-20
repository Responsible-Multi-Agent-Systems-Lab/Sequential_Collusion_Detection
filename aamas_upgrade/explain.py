"""Why did a detector alarm? Occlusion explanations (upgrade item 6).

For one market and one detector, replace a feature (or a whole group of features) with its median over honest
calibration markets and see how far the score falls. A large fall means that feature pushed the score up
relative to an honest market. This is a statement about the detector's score, not a proof of collusion, and
features that are correlated can share credit or hide each other (removing one may change little because
another still carries the signal). It works for every detector because it only needs ``score``.
"""

from __future__ import annotations

import numpy as np

from bidrig.features import TABLE_FEATURES
from bidrig.features.groups import FEATURE_GROUPS

GROUP_LABELS = {
    "lit": "literature screens (CV, skew, kurtosis, relative distance...)",
    "dep": "dependence between firms (bid correlation, repeat wins, near ties...)",
    "part": "participation (who bids, how often)",
    "change": "change over time (bid residuals, gaps, number of bids)",
    "seq": "sequential evidence (CUSUM, hidden-state posterior)",
}
TOP_FEATURES = 6


def honest_reference(calib_X: np.ndarray) -> np.ndarray:
    """Per-feature median over honest markets (NaN-safe)."""
    return np.nanmedian(calib_X, axis=0)


def _column_groups() -> dict[str, list[int]]:
    cols = {g: [TABLE_FEATURES.index(f) for f in fs] for g, fs in FEATURE_GROUPS.items()}
    placed = {c for v in cols.values() for c in v}
    rest = [i for i in range(len(TABLE_FEATURES)) if i not in placed]
    if rest:
        cols["base"] = rest  # published-method adaptations
    return cols


def explain_detector(model, row: np.ndarray, reference: np.ndarray) -> dict:
    """Score drops when each group, then each single feature, is set to its honest median.

    ``row`` is one feature row (1 x p). Returns the score and, sorted by drop, the groups and the top features.
    """
    row = np.atleast_2d(row).astype(float)
    base = float(model.score(row)[0])
    groups = _column_groups()
    variants = []
    for cols in groups.values():
        v = row.copy()
        v[0, cols] = reference[cols]
        variants.append(v[0])
    for j in range(row.shape[1]):
        v = row.copy()
        v[0, j] = reference[j]
        variants.append(v[0])
    scores = model.score(np.array(variants))
    g_drop = {g: base - float(scores[i]) for i, g in enumerate(groups)}
    f_drop = [base - float(s) for s in scores[len(groups) :]]
    order = sorted(range(row.shape[1]), key=lambda j: -f_drop[j])[:TOP_FEATURES]
    return {
        "score": base,
        "groups": sorted(
            (
                {
                    "group": g,
                    "label": GROUP_LABELS.get(g, "published-method adaptations"),
                    "drop": d,
                }
                for g, d in g_drop.items()
            ),
            key=lambda x: -x["drop"],
        ),
        "features": [
            {
                "name": TABLE_FEATURES[j],
                "value": None if not np.isfinite(row[0, j]) else float(row[0, j]),
                "honest_median": float(reference[j]),
                "drop": f_drop[j],
            }
            for j in order
        ],
    }
