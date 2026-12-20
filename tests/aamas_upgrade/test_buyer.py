import numpy as np
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade import buyer
from aamas_upgrade.backend import app as upgrade
from bidrig.features import TABLE_FEATURES
from demo.backend import service


def test_market_price_is_the_winning_bid_over_the_estimate_averaged_over_tenders():
    bids = np.array([[1.0, 2.0], [4.0, 3.0]])
    assert buyer.market_price(bids, [1.0, 2.0], [0, 1]) == pytest.approx((1.0 + 1.5) / 2)


def test_bootstrap_interval_contains_the_point_estimate_and_is_repeatable():
    a, b = np.array([1.1, 1.2, 1.15, 1.18]), np.array([1.0, 1.02, 0.98, 1.01])
    lo, hi = buyer.bootstrap_ratio(a, b)
    point = a.mean() / b.mean() - 1
    assert lo <= point <= hi
    assert (lo, hi) == buyer.bootstrap_ratio(a, b)


def test_summarise_reports_overcharge_only_for_cartel_kinds():
    prices = {
        "honest": [1.0, 1.0, 1.0],
        "default_cartel": [1.1, 1.1, 1.1],
        "learned_cartel": [1.2, 1.2, 1.2],
    }
    alarmed = {
        "honest": [False, True, False],
        "default_cartel": [True] * 3,
        "learned_cartel": [False] * 3,
    }
    s = buyer.summarise(prices, alarmed)
    assert "overcharge" not in s["kinds"]["honest"]
    assert s["kinds"]["default_cartel"]["overcharge"] == pytest.approx(0.1)
    assert s["kinds"]["learned_cartel"]["overcharge"] == pytest.approx(0.2)
    assert s["kinds"]["honest"]["alarm_rate"] == pytest.approx(1 / 3)
    assert s["kinds"]["learned_cartel"]["overcharge_ci"][0] == pytest.approx(
        0.2
    )  # no spread: zero-width interval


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
    monkeypatch.setattr(upgrade, "BUYER_MARKETS", 3)
    monkeypatch.setattr(upgrade, "_BUYER_CACHE", {})
    return TestClient(upgrade.app)


def test_the_endpoint_plays_all_three_kinds_under_the_chosen_rule(client):
    r = client.post("/api/buyer", json={"rule": "average_bid"}).json()
    assert r["rule"] == "average_bid" and "Italian" in r["text"]
    assert set(r["kinds"]) == set(buyer.KINDS)
    assert all(v["n"] == 3 and v["price"] > 0 for v in r["kinds"].values())
    assert "overcharge" in r["kinds"]["learned_cartel"]


def test_the_result_is_cached_per_rule_and_repeatable(client):
    a = client.post("/api/buyer", json={"rule": "price_floor"}).json()
    assert "price_floor" in upgrade._BUYER_CACHE
    assert client.post("/api/buyer", json={"rule": "price_floor"}).json() == a


def test_an_unknown_rule_is_refused(client):
    assert client.post("/api/buyer", json={"rule": "vickrey"}).status_code == 422


def test_the_demo_simulator_defaults_to_first_price_and_refuses_unknown_rules():
    a = service.simulate(service.SimRequest(mechanism="honest", seed=4))
    b = service.simulate(service.SimRequest(mechanism="honest", seed=4, rule="first_price"))
    assert a["bids"] == b["bids"]
    with pytest.raises(ValueError):
        service.simulate(service.SimRequest(mechanism="honest", seed=4, rule="vickrey"))
    c = service.simulate(service.SimRequest(mechanism="honest", seed=4, rule="average_bid"))
    assert c["bids"] != a["bids"] or c["winners"] != a["winners"]
