import numpy as np
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade import regulate
from aamas_upgrade.backend import app as upgrade
from bidrig.features import TABLE_FEATURES
from demo.backend import service

rng = np.random.default_rng(5)
CALIB = rng.normal(size=(400, 2))  # two toy detectors, honest scores ~ N(0,1)


def toy():
    honest = rng.normal(size=(10, 2))
    cartel = rng.normal(loc=3.0, size=(10, 2))
    return np.vstack([honest, cartel]), ["honest"] * 10 + ["default_cartel"] * 10


def test_thresholds_follow_the_false_alarm_level():
    low, high = regulate.thresholds(CALIB, 0.01), regulate.thresholds(CALIB, 0.20)
    assert np.all(low > high)
    assert np.all(np.abs(high - 0.84) < 0.2)  # the 80th percentile of N(0,1)


def test_requiring_more_detectors_to_agree_never_acts_on_more_markets():
    scores, _ = toy()
    counts = [regulate.acts(scores, CALIB, 0.05, k).sum() for k in (1, 2)]
    assert counts[0] >= counts[1]


def test_a_laxer_false_alarm_level_never_acts_on_fewer_markets():
    scores, _ = toy()
    counts = [regulate.acts(scores, CALIB, far, 1).sum() for far in (0.01, 0.05, 0.2)]
    assert counts == sorted(counts)


def test_play_counts_per_kind_and_the_net_score():
    scores = np.array([[5.0, 5.0], [-5.0, -5.0], [5.0, -5.0], [-5.0, -5.0]])
    kinds = ["honest", "honest", "default_cartel", "default_cartel"]
    r = regulate.play(scores, kinds, CALIB, 0.05, 1)
    assert r["by_kind"]["honest"] == {"n": 2, "acted": 1, "rate": 0.5}
    assert r["by_kind"]["default_cartel"]["acted"] == 1
    assert r["by_kind"]["learned_cartel"] == {"n": 0, "acted": 0, "rate": None}
    assert r["net"] == 1 - 1
    assert regulate.play(scores, kinds, CALIB, 0.05, 2)["by_kind"]["default_cartel"]["acted"] == 0


def test_bad_settings_are_refused():
    scores, _ = toy()
    with pytest.raises(ValueError):
        regulate.acts(scores, CALIB, 0.05, 3)
    with pytest.raises(ValueError):
        regulate.acts(scores, CALIB, 0.0, 1)


def test_curve_covers_every_choice():
    scores, kinds = toy()
    c = regulate.curve(scores, kinds, CALIB)
    assert len(c) == len(regulate.FAR_LEVELS) * 2
    assert {(x["far"], x["k"]) for x in c} == {(f, k) for f in regulate.FAR_LEVELS for k in (1, 2)}


@pytest.fixture(scope="module")
def store():
    r = np.random.default_rng(11)
    n = 300
    X = r.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    return service.ModelStore.fit(X, y, r.normal(size=(120, len(TABLE_FEATURES))))


@pytest.fixture()
def client(store, monkeypatch):
    monkeypatch.setattr(service, "get_store", lambda refit=False: store)
    monkeypatch.setattr(upgrade, "REG_MARKETS", 3)
    monkeypatch.setattr(upgrade, "_REG_DATA", None)
    monkeypatch.setattr(
        upgrade,
        "calib_rows",
        lambda: np.random.default_rng(2).normal(size=(80, len(TABLE_FEATURES))),
    )
    return TestClient(upgrade.app)


def test_the_endpoint_plays_fixed_markets_and_returns_the_preset_and_the_curve(client):
    r = client.post("/api/regulate", json={"far": 0.1, "k": 2}).json()
    assert r["detectors"] == list(service.OURS)
    assert {kind: v["n"] for kind, v in r["by_kind"].items()} == {
        "honest": 3,
        "default_cartel": 3,
        "learned_cartel": 3,
    }
    assert r["preset"]["far"] == 0.05 and r["preset"]["k"] == 1
    assert len(r["curve"]) == len(regulate.FAR_LEVELS) * 4
    assert client.post("/api/regulate", json={"far": 0.1, "k": 2}).json()["net"] == r["net"]


def test_the_endpoint_refuses_out_of_range_settings(client):
    assert client.post("/api/regulate", json={"far": 0.5, "k": 1}).status_code == 422
    assert client.post("/api/regulate", json={"far": 0.05, "k": 5}).status_code == 422
    assert client.post("/api/regulate", json={"far": 0.0, "k": 1}).status_code == 422
