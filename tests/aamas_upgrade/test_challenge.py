import numpy as np
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade.backend import app as upgrade
from bidrig.features import TABLE_FEATURES
from demo.backend import service


@pytest.fixture(scope="module")
def store():
    rng = np.random.default_rng(11)
    n = 300
    X = rng.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    return service.ModelStore.fit(X, y, rng.normal(size=(120, len(TABLE_FEATURES))))


@pytest.fixture()
def client(store, monkeypatch):
    monkeypatch.setattr(service, "get_store", lambda refit=False: store)
    return TestClient(upgrade.app)


def test_the_challenge_plays_six_fixed_markets_and_scores_the_visitor(client):
    r = client.post("/api/challenge", json={"inflation": 0.25, "gap": 0.25}).json()
    assert r["markets"] == 6 and [m["seed"] for m in r["results"]] == list(range(8000, 8006))
    assert r["evaded"] == sum(m["evaded"] for m in r["results"])
    assert r["evasion_rate"] == pytest.approx(r["evaded"] / 6)
    assert r["overcharge_if_undetected"] == pytest.approx(0.1875)
    assert r["score"] == pytest.approx(0.1875 * r["evasion_rate"])
    for m in r["results"]:
        assert m["evaded"] == (m["alarmed"] == [])
        assert set(m["alarmed"]) <= set(service.OURS)


def test_the_same_setting_always_gets_the_same_result(client):
    a = client.post("/api/challenge", json={"inflation": 0.1, "gap": 0.05}).json()
    b = client.post("/api/challenge", json={"inflation": 0.1, "gap": 0.05}).json()
    assert a["results"] == b["results"]


def test_the_score_is_overcharge_times_evasion_so_no_evasion_scores_zero(client):
    r = upgrade.run_challenge(0.0, 0.0)  # no inflation: nothing to gain whatever the detectors do
    assert r["overcharge_if_undetected"] == 0.0 and r["score"] == 0.0


def test_out_of_range_settings_are_rejected(client):
    assert client.post("/api/challenge", json={"inflation": 0.6, "gap": 0.1}).status_code == 422
    assert client.post("/api/challenge", json={"inflation": -0.1, "gap": 0.1}).status_code == 422
    assert client.post("/api/challenge", json={"inflation": 0.1}).status_code == 422


def test_the_reference_numbers_come_from_the_recorded_policy(client):
    r = client.post("/api/challenge", json={"inflation": 0.1, "gap": 0.1}).json()
    if "reference" in r:  # present when agent_policy.json exists
        assert set(r["reference"]) == {"default_cartel", "learned_cartel", "n"}
        assert 0.0 <= r["reference"]["learned_cartel"]["evasion_rate"] <= 1.0


def test_the_upgrade_app_keeps_every_demo_route(client):
    routes = {r.path for r in upgrade.app.routes}
    assert {
        "/api/simulate",
        "/api/score/stream",
        "/api/agent",
        "/api/armsrace",
        "/api/challenge",
    } <= routes
