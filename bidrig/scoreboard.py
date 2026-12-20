"""Headline numbers read from the logged result files (shared by the report figures and the demo).

Nothing here is typed in by hand: every value is read from ``results/``.
"""

import json
import re
from pathlib import Path

import numpy as np

from bidrig.cli import RESULTS
from bidrig.detectors.names import current, from_record

COUNTRIES = ("brazil", "italy", "japan")
OURS = (
    "full_signal_boosting",
    "single_null_boosting",
    "logistic_dependence",
    "bandit_selected_boosting",
)
CV_NAME = "CV screen (credited)"
PUBLISHED_SHOWN = ("variance_screen", "isolation_forest", "relative_distance", "ml_screens")
TENDER_DETECTOR = "per-tender detector"


def _load(path: Path):
    return from_record(json.loads(Path(path).read_text(encoding="utf-8")))


def sim_macro() -> dict[str, float]:
    """Macro leave-one-mechanism-out AUC per detector from the logged literature comparison."""
    text = (RESULTS / "literature" / "literature_comparison_lit_cmp_v1.md").read_text(
        encoding="utf-8"
    )
    out = {}
    for line in text.splitlines():
        m = re.match(r"\| ([\w:]+) \| ([0-9.]+) \[", line)
        if m:
            out[current(m.group(1))] = float(m.group(2))
    return out


def real_values() -> dict[tuple[str, str], float]:
    """Tender AUC per (method, country): published methods, our sparse-trained fits, the
    per-tender detector, and the credited CV screen."""
    try:
        scoring = _load(RESULTS / "real" / "real_market_scoring_1.json")["results"]
        sparse = _load(RESULTS / "retraining" / "sparse_training_real.json")
        cv = _load(RESULTS / "real" / "cv_screen_baseline.json")
        tender = _load(RESULTS / "retraining" / "tender_detector_real.json")
    except FileNotFoundError:  # the real-data results are not shipped with this repository
        return {}
    vals = {}
    for c in COUNTRIES:
        vals[(CV_NAME, c)] = cv[c]["auc"]["point"]
        for pub in PUBLISHED_SHOWN:
            vals[(f"pub:{pub}", c)] = scoring[c][f"pub:{pub}"]["auc"]["point"]
        for d in OURS:
            vals[(d, c)] = float(np.mean(sparse[c]["seed_auc"][f"{d}|pooled"]))
        vals[(TENDER_DETECTOR, c)] = tender[c]["tender_detector"]["auc"]["point"]
    return vals
