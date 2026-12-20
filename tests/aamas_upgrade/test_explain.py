import numpy as np
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade import explain
from aamas_upgrade.backend import app as upgrade
from bidrig.features import TABLE_FEATURES
from demo.backend import service

CV = TABLE_FEATURES.index("lit_cv_mean")


class OneFeatureModel:
    """Score = how far column CV falls below zero."""

    def score(self, X):
        return -np.atleast_2d(X)[:, CV]


def test_a_feature_that_drives_the_score_gets_the_largest_drop():
    ref = np.zeros(len(TABLE_FEATURES))
    row = np.zeros((1, len(TABLE_FEATURES)))
    row[0, CV] = -2.0
    out = explain.explain_detector(OneFeatureModel(), row, ref)
    assert out["score"] == 2.0
    assert out["features"][0]["name"] == "lit_cv_mean" and out["features"][0]["drop"] == 2.0
    assert out["groups"][0]["group"] == "lit" and out["groups"][0]["drop"] == 2.0
    assert all(g["drop"] == 0.0 for g in out["groups"][1:])
    assert len(out["features"]) == explain.TOP_FEATURES


def test_a_market_that_looks_honest_gets_no_drops():
    ref = np.arange(len(TABLE_FEATURES), dtype=float)
    out = explain.explain_detector(OneFeatureModel(), ref[None, :].copy(), ref)
    assert all(g["drop"] == 0.0 for g in out["groups"])


def test_every_column_belongs_to_exactly_one_group():
    cols = explain._column_groups()
    flat = [c for v in cols.values() for c in v]
    assert sorted(flat) == list(range(len(TABLE_FEATURES)))


def test_honest_reference_is_the_median_ignoring_nan():
    X = np.array([[1.0, np.nan], [3.0, 5.0], [100.0, 7.0]])
    assert list(explain.honest_reference(X)) == [3.0, 6.0]


@pytest.fixture(scope="module")
def store():
    rng = np.random.default_rng(11)
    n = 300
    X = rng.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, CV] -= 1.5
    return service.ModelStore.fit(X, y, rng.normal(size=(120, len(TABLE_FEATURES))))


@pytest.fixture()
def client(store, monkeypatch):
    monkeypatch.setattr(service, "get_store", lambda refit=False: store)
    monkeypatch.setattr(upgrade, "_REFERENCE", np.zeros(len(TABLE_FEATURES)))
    return TestClient(upgrade.app)


def market():
    m = service.simulate(
        service.SimRequest(
            mechanism="cover_bidding", n_firms=12, n_tenders=30, cartel_size=4, seed=3
        )
    )
    return {"bids": m["bids"], "estimate": m["estimate"], "seed": 3}


def test_explain_returns_the_four_detectors_with_their_scores_and_alarms(client):
    r = client.post("/api/explain", json=market()).json()
    assert set(r["detectors"]) == set(service.OURS)
    for d, e in r["detectors"].items():
        assert e["alarm"] == (e["score"] > e["threshold"])
        assert len(e["groups"]) >= 5 and len(e["features"]) == explain.TOP_FEATURES
        assert e["groups"] == sorted(e["groups"], key=lambda g: -g["drop"])


def test_explain_matches_the_score_route(client):
    m = market()
    ex = client.post("/api/explain", json=m).json()
    sc = client.post("/api/score", json={**m, "checkpoints": False}).json()["final"]
    for d in service.OURS:
        assert ex["detectors"][d]["score"] == pytest.approx(sc[d]["score"])


def test_explain_rejects_a_malformed_market(client):
    assert (
        client.post("/api/explain", json={"bids": [[1.0]], "estimate": [1.0, 2.0]}).status_code
        == 422
    )
