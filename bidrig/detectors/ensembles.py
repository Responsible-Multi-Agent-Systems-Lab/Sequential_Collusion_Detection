"""Variant: a detector fused with the variance screen by summing standardised scores.

Each component is fitted on the tuning split; its scores on the tuning rows give the mean and
standard deviation used to standardise it, so the fused score needs no labels beyond the
components' own fits. Components are built lazily through ``make``.
"""

from __future__ import annotations

import numpy as np

from bidrig.detectors.base import make, register

SCREEN = "pub:variance_screen"
BASES = (
    "full_signal_boosting",
    "single_null_boosting",
    "logistic_dependence",
    "bandit_selected_boosting",
)


class ZEnsemble:
    def __init__(self, components: tuple[str, ...]):
        self.components = components

    def fit(self, X: np.ndarray, y: np.ndarray) -> "ZEnsemble":
        self.models = [make(c).fit(X, y) for c in self.components]
        raw = [m.score(X) for m in self.models]
        self.mu = [float(np.mean(s)) for s in raw]
        self.sd = [float(np.std(s)) + 1e-12 for s in raw]
        return self

    def score(self, X: np.ndarray) -> np.ndarray:
        parts = [(m.score(X) - mu) / sd for m, mu, sd in zip(self.models, self.mu, self.sd)]
        return np.sum(parts, axis=0)


ENSEMBLES = tuple(f"ens:{b}+cv" for b in BASES)
for _base in BASES:
    register(f"ens:{_base}+cv")(lambda b=_base: ZEnsemble((b, SCREEN)))
