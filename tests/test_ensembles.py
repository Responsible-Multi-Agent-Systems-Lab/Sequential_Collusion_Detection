import numpy as np
import pytest

from bidrig.detectors import make
from bidrig.detectors.ensembles import ENSEMBLES
from bidrig.features import TABLE_FEATURES


def table(n=300, seed=21):
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    X[rng.random(X.shape) < 0.03] = np.nan
    return X, y


@pytest.mark.parametrize("name", ENSEMBLES)
def test_ensemble_fits_scores_and_is_deterministic(name):
    X, y = table()
    a = make(name).fit(X, y).score(X)
    b = make(name).fit(X, y).score(X)
    assert a.shape == (len(y),) and np.all(np.isfinite(a))
    assert np.array_equal(a, b)
    assert a[y == 1].mean() > a[y == 0].mean()
