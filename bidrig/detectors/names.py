"""Formal names of our four detectors, and the translation from the names used before 2026-12-19.

Saved results, logs, locked-run records and ``tests/golden/reference.json`` were written under the old names and are
kept exactly as they were. Code that reads them passes the loaded data through ``from_record``.
"""

from __future__ import annotations

import re

LEGACY_NAMES = {
    "full_gbm": "full_signal_boosting",
    "previous": "single_null_boosting",
    "stat_auc": "logistic_dependence",
    "rl_screens": "bandit_selected_boosting",
}
TITLES = {
    "full_signal_boosting": "Full-Signal Boosting",
    "single_null_boosting": "Single-Null Boosting",
    "logistic_dependence": "Logistic Dependence",
    "bandit_selected_boosting": "Bandit-Selected Boosting",
}
_OLD = re.compile(r"(?<![A-Za-z0-9_])(" + "|".join(LEGACY_NAMES) + r")(?![A-Za-z0-9_])")


def current(key: str) -> str:
    """A record's key under today's names: ``full_gbm|pooled`` becomes ``full_signal_boosting|pooled``."""
    return _OLD.sub(lambda m: LEGACY_NAMES[m.group(1)], key)


def from_record(data):
    """Loaded JSON with every dictionary key, and every string that is exactly an old name, under today's names."""
    if isinstance(data, dict):
        return {current(k): from_record(v) for k, v in data.items()}
    if isinstance(data, list):
        return [from_record(v) for v in data]
    return LEGACY_NAMES.get(data, data) if isinstance(data, str) else data
