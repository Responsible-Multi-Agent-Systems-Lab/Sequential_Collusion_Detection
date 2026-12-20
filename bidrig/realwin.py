"""Sliding-window markets on the real tenders (LIT-3 onwards, docs/experiment_log.md).

A window is ``window`` consecutive tenders with every firm that bids in them; its market
features are scored by a simulator-trained detector, and each tender takes the score of the
window centred nearest to it. Window features are cached under ``cache/realwin_*``.
"""

from concurrent.futures import ProcessPoolExecutor

import numpy as np

from bidrig.datasets import CACHE_DIR, FEATURE_VERSION
from bidrig.features import TABLE_FEATURES, market_features
from bidrig.realdata import load
from bidrig.realeval import tender_matrix

DATASETS_USED = ("brazil", "italy", "japan")
WINDOW, STRIDE, FAR, SIM_SEED = 30, 5, 0.05, 0


def window_row(args):
    bids, est, k = args
    keep = ~np.isnan(bids).all(axis=0)
    f = market_features(bids[:, keep], est, np.random.default_rng([2026, k]))
    return [f[c] for c in TABLE_FEATURES]


def window_features(name: str, workers: int, window: int = WINDOW, stride: int = STRIDE):
    """(window feature matrix, window start positions, tender labels) for one real dataset."""
    path = CACHE_DIR / f"realwin_v{FEATURE_VERSION}_{name}_W{window}_S{stride}.npz"
    bids, est, lab, tid, _ = tender_matrix(load(name))
    starts = list(range(0, bids.shape[0] - window + 1, stride))
    if path.exists():
        return np.load(path)["X"], starts, lab
    jobs = [(bids[s : s + window], est[s : s + window], k) for k, s in enumerate(starts)]
    with ProcessPoolExecutor(max_workers=workers) as ex:
        X = np.array(list(ex.map(window_row, jobs, chunksize=2)), dtype=float)
    CACHE_DIR.mkdir(exist_ok=True)
    np.savez(path, X=X)
    return X, starts, lab


def tender_window_index(n_tenders: int, starts: list, window: int = WINDOW) -> np.ndarray:
    """For each tender, the index of the window whose centre is nearest."""
    centres = np.array(starts) + window // 2
    return np.abs(np.arange(n_tenders)[:, None] - centres[None, :]).argmin(axis=1)
