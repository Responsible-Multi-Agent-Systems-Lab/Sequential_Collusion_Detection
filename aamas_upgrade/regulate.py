"""Be the regulator (upgrade item 2).

The visitor chooses two things, and plays on a fixed set of markets (honest, default cartel, learned cartel):

  far  how many honest markets each of our four detectors may falsely alarm on (sets every detector's threshold
       from honest calibration markets, as in the project);
  k    how many of the four detectors must alarm before the regulator acts.

Everything here is pure: it takes score matrices, so it is tested without the real detectors. The backend
builds the matrices once from the real detectors.
"""

from __future__ import annotations

import numpy as np

from bidrig.metrics import threshold_at_far

FAR_LEVELS = (0.01, 0.02, 0.05, 0.10, 0.20)
KINDS = ("honest", "default_cartel", "learned_cartel")
PRESET = {"far": 0.05, "k": 1}  # the project's own setting: any of the four alarming, 5 % each


def thresholds(calib_scores: np.ndarray, far: float) -> np.ndarray:
    """One alarm threshold per detector (column) from honest calibration scores."""
    return np.array(
        [threshold_at_far(calib_scores[:, j], far) for j in range(calib_scores.shape[1])],
        dtype=float,
    )


def acts(scores: np.ndarray, calib_scores: np.ndarray, far: float, k: int) -> np.ndarray:
    """True per market where at least k detectors alarm."""
    if not 1 <= k <= scores.shape[1]:
        raise ValueError(f"k must be between 1 and {scores.shape[1]}")
    if not 0.0 < far < 1.0:
        raise ValueError("far must be between 0 and 1")
    return (scores > thresholds(calib_scores, far)).sum(axis=1) >= k


def play(
    scores: np.ndarray, kinds: list[str], calib_scores: np.ndarray, far: float, k: int
) -> dict:
    """Rates per kind of market, and a net score: cartel markets acted on minus honest markets acted on
    (a stated, equal weighting: one wrongly investigated honest market costs as much as one caught cartel earns).
    """
    fired = acts(scores, calib_scores, far, k)
    kinds_arr = np.asarray(kinds)
    out = {"far": far, "k": k, "by_kind": {}}
    for kind in KINDS:
        mask = kinds_arr == kind
        n = int(mask.sum())
        out["by_kind"][kind] = {"n": n, "acted": int(fired[mask].sum())}
        out["by_kind"][kind]["rate"] = out["by_kind"][kind]["acted"] / n if n else None
    caught = sum(out["by_kind"][c]["acted"] for c in KINDS if c != "honest")
    wrong = out["by_kind"]["honest"]["acted"]
    out["net"] = caught - wrong
    return out


def curve(scores: np.ndarray, kinds: list[str], calib_scores: np.ndarray) -> list[dict]:
    """Every (far, k) the visitor can pick, so the page can show where their choice sits among the others."""
    return [
        {
            "far": far,
            "k": k,
            "honest": r["by_kind"]["honest"]["rate"],
            "default_cartel": r["by_kind"]["default_cartel"]["rate"],
            "learned_cartel": r["by_kind"]["learned_cartel"]["rate"],
            "net": r["net"],
        }
        for far in FAR_LEVELS
        for k in range(1, scores.shape[1] + 1)
        for r in [play(scores, kinds, calib_scores, far, k)]
    ]
