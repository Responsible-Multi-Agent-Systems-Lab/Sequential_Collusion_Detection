import numpy as np

from bidrig.detectors import make
from bidrig.features import TABLE_FEATURES
from bidrig.tender_screen import cv_screen_scores


def bids():
    rng = np.random.default_rng(3)
    out = np.full((40, 8), np.nan)
    for t in range(40):
        n = int(rng.integers(3, 9))
        out[t, :n] = 100 * (1 + rng.normal(0, 0.12, n))
    out[0, :6] = [100, 100.5, 101, 100.2, 100.8, 100.1]  # unusually tight tender
    out[1, :] = np.nan
    out[1, :2] = [100, 130]  # only two bids: CV undefined
    return out


def test_tight_tender_scores_higher_than_the_others():
    s = cv_screen_scores(bids())
    assert np.all(np.isfinite(s))
    assert s[0] == s.max()


def test_two_bid_tender_takes_the_median_and_scores_are_deterministic():
    b = bids()
    s = cv_screen_scores(b)
    assert np.array_equal(s, cv_screen_scores(b))
    assert np.isclose(s[1], np.median(np.delete(s, 1)))


def test_agrees_in_direction_with_the_market_level_variance_screen():
    rng = np.random.default_rng(5)
    X = rng.normal(size=(300, len(TABLE_FEATURES)))
    y = (np.arange(300) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5  # cartel markets: lower CV
    assert make("pub:variance_screen").fit(X, y).sign == -1.0
