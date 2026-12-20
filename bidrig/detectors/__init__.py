"""Detector designs. Importing this package registers every design by name.

One module per detector family, all depending only on ``base`` (interface and registry),
``config`` / ``priors`` (shared settings) and ``bidrig.features``; no module imports another:

  gbm_groups     ``full_signal_boosting`` and its ablations / baselines (gradient boosting on feature groups)
  multi_detector multi-metric detector combinations across all logical metric tiers
  single_screen  one literature screen on its own
  tail_fused     knowledge-directed tail score, and its fusion with the GBM
  single_null_boosting  variant: ``full_signal_boosting`` without the within-firm null columns
  logistic_dependence  variant: validation-tuned logistic regression
  bandit_selected_boosting  variant: screen-subset selection by a bandit
  published_methods  re-implemented published ideas (``pub:*``) for the literature comparison
  ensembles      variant: each detector fused with the variance screen (``ens:*``)

Use ``make(name)`` to build a detector; every detector has ``fit(X, y)`` and ``score(X)``.
"""

from bidrig.detectors import (  # noqa: F401  (importing a module registers its designs)
    bandit_selected_boosting,
    ensembles,
    gbm_groups,
    logistic_dependence,
    multi_detector,
    published_methods,
    single_null_boosting,
    single_screen,
    tail_fused,
)
from bidrig.detectors.base import REGISTRY, Detector, GBMOn, make, register
from bidrig.detectors.multi_detector import (
    ALL_COMBINATIONS,
    METRIC_COMBINATIONS_BY_TIER,
    MultiDetectorSuite,
    MultiMetricGBM,
)
from bidrig.detectors.single_screen import SINGLE_SCREENS

BASELINES = ("lit_gbm",) + tuple(f"single:{f}" for f in SINGLE_SCREENS)

__all__ = [
    "ALL_COMBINATIONS",
    "BASELINES",
    "METRIC_COMBINATIONS_BY_TIER",
    "REGISTRY",
    "Detector",
    "GBMOn",
    "MultiDetectorSuite",
    "MultiMetricGBM",
    "make",
    "register",
]
