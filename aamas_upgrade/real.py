"""The real pieces for the arms race: a regulator made of our four detectors, and market feature rows."""

from __future__ import annotations

import numpy as np

from bidrig.datasets import load_table
from bidrig.detectors.base import GBMOn
from bidrig.metrics import threshold_at_far
from bidrig.models import make_design
from demo.backend import service

FAR = 0.05


def make_row(params: dict) -> np.ndarray:
    """Simulate one market and return its feature row (same features and random stream as the demo)."""
    market = service.simulate(service.SimRequest(**params))
    bids = np.array(
        [[np.nan if x is None else x for x in row] for row in market["bids"]], dtype=float
    )
    est = np.array(market["estimate"], dtype=float)
    rng = np.random.default_rng([params["seed"], service.DEMO_STREAM, 1])
    return service._features_row(bids, est, rng)[0]


class RealRegulator:
    """Our four detectors fitted on the simulated tuning split, thresholds at 5 % false alarms on the calib
    split. `update` adds collusion examples to the training data, refits and recalibrates."""

    def __init__(
        self, X: np.ndarray, y: np.ndarray, calib_X: np.ndarray, freeze_rl_selection: bool = False
    ):
        """``freeze_rl_selection``: when refitting, ``bandit_selected_boosting`` keeps the signal groups it chose the first time
        and only refits its model on them (its selection takes about 15 s; used for the live arms race).
        """
        self.X, self.y, self.calib = X.copy(), y.copy(), calib_X
        self.freeze_rl_selection = freeze_rl_selection
        self._fit()

    @classmethod
    def from_tables(cls, seed: int = 0) -> "RealRegulator":
        tune, calib = load_table(seed, "tuning"), load_table(seed, "calib")
        return cls(tune.X, tune.y, calib.X)

    def _fit(self) -> None:
        previous = getattr(self, "models", None)
        self.models = {}
        for d in service.OURS:
            if (
                self.freeze_rl_selection
                and d == "bandit_selected_boosting"
                and previous is not None
            ):
                model = previous[d]  # same chosen signal groups, model refitted on all the data
                model._gbm = GBMOn(model.features).fit(self.X, self.y)
                self.models[d] = model
            else:
                self.models[d] = make_design(d).fit(self.X, self.y)
        self.thr = {
            d: float(threshold_at_far(self.models[d].score(self.calib), FAR)) for d in service.OURS
        }

    def alarms(self, rows: np.ndarray) -> np.ndarray:
        return np.column_stack([self.models[d].score(rows) > self.thr[d] for d in service.OURS])

    def evaded(self, rows: np.ndarray) -> np.ndarray:
        return ~self.alarms(rows).any(axis=1)

    def update(self, new_collusive_rows: np.ndarray) -> None:
        self.X = np.vstack([self.X, new_collusive_rows])
        self.y = np.concatenate([self.y, np.ones(len(new_collusive_rows), dtype=self.y.dtype)])
        self._fit()

    def snapshot(self) -> dict:
        return {
            "thresholds": self.thr,
            "n_train": int(len(self.y)),
            "n_collusive": int(self.y.sum()),
        }
