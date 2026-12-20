import numpy as np
import pytest
from fastapi.testclient import TestClient

from bidrig.features import TABLE_FEATURES
from demo.backend import app as app_module
from demo.backend import service


@pytest.fixture(scope="module")
def store():
    """Detectors fitted on a small synthetic table, so the tests need no cached features."""
    rng = np.random.default_rng(11)
    n = 300
    X = rng.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    calib = rng.normal(size=(120, len(TABLE_FEATURES)))
    return service.ModelStore.fit(X, y, calib)


@pytest.fixture()
def client(store, monkeypatch):
    monkeypatch.setattr(service, "get_store", lambda refit=False: store)
    return TestClient(app_module.app)


def test_health_and_meta(client):
    assert client.get("/api/health").json() == {"status": "ok"}
    meta = client.get("/api/meta").json()
    names = {m["name"] for m in meta["mechanisms"]}
    assert {"honest", "rotation", "cover_bidding", "bid_suppression", "uniform_markup"} <= names
    assert any(d["name"] == "full_signal_boosting" and d["ours"] for d in meta["detectors"])
    assert any(d["name"].startswith("pub:") and d["credited"] for d in meta["detectors"])
    assert meta["real_scoreboard_enabled"] is False


def test_simulate_is_deterministic_and_well_formed(client):
    body = {"mechanism": "rotation", "n_firms": 10, "n_tenders": 25, "seed": 3}
    a, b = (
        client.post("/api/simulate", json=body).json(),
        client.post("/api/simulate", json=body).json(),
    )
    assert a == b
    assert len(a["bids"]) == 25 and len(a["bids"][0]) == 10 and len(a["estimate"]) == 25
    assert a["truth"]["collusive"] and len(a["truth"]["members"]) >= 2
    assert all(w is not None and a["bids"][t][w] is not None for t, w in enumerate(a["winners"]))
    other = client.post("/api/simulate", json={**body, "seed": 4}).json()
    assert other["bids"] != a["bids"]


def test_honest_market_has_no_cartel(client):
    r = client.post("/api/simulate", json={"mechanism": "honest", "seed": 1}).json()
    assert not r["truth"]["collusive"] and r["truth"]["members"] == []


def test_cartel_size_and_cover_overrides_apply(client):
    r = client.post(
        "/api/simulate",
        json={
            "mechanism": "cover_bidding",
            "n_firms": 14,
            "n_tenders": 30,
            "seed": 2,
            "cartel_size": 5,
            "cover": {"infl_lo": 0.2, "infl_hi": 0.3},
        },
    ).json()
    assert len(r["truth"]["members"]) == 5
    assert r["truth"]["parameters"]["infl_lo"] == pytest.approx(0.2)
    assert r["truth"]["parameters"]["infl_hi"] == pytest.approx(0.3)


@pytest.mark.parametrize(
    "body",
    [
        {"mechanism": "nope"},
        {"mechanism": "rotation", "n_firms": 5},
        {"mechanism": "rotation", "n_tenders": 61},
        {"mechanism": "rotation", "n_firms": 8, "cartel_size": 9},
        {"mechanism": "rotation", "cover": {"bogus": 0.1}},
    ],
)
def test_bad_simulation_requests_are_rejected(client, body):
    assert client.post("/api/simulate", json=body).status_code == 422


def test_score_returns_every_detector_and_checkpoints(client, store):
    market = client.post(
        "/api/simulate",
        json={"mechanism": "price_fixing", "n_firms": 10, "n_tenders": 25, "seed": 5},
    ).json()
    r = client.post(
        "/api/score", json={"bids": market["bids"], "estimate": market["estimate"], "seed": 5}
    ).json()
    assert set(r["final"]) == set(service.DESIGNS)
    one = r["final"]["full_signal_boosting"]
    assert set(one) == {"score", "threshold", "alarm"} and isinstance(one["alarm"], bool)
    assert len(r["tender_cv_score"]) == 25
    assert [c["tenders"] for c in r["checkpoints"]] == [10, 15, 20]
    again = client.post(
        "/api/score", json={"bids": market["bids"], "estimate": market["estimate"], "seed": 5}
    ).json()
    assert again == r


def test_score_rejects_bad_markets(client):
    ok_bids = [[1.0] * 8 for _ in range(25)]
    assert (
        client.post("/api/score", json={"bids": ok_bids, "estimate": [1.0] * 24}).status_code == 422
    )
    assert (
        client.post("/api/score", json={"bids": [[1.0] * 8] * 5, "estimate": [1.0] * 5}).status_code
        == 422
    )
    bad = [row[:] for row in ok_bids]
    bad[0][0] = -3.0
    assert client.post("/api/score", json={"bids": bad, "estimate": [1.0] * 25}).status_code == 422


def test_real_scoreboard_is_off_unless_enabled(client, monkeypatch):
    monkeypatch.delenv("DEMO_SHOW_REAL", raising=False)
    assert client.get("/api/scoreboard").json()["real"] is None


def _market(client, **kw):
    body = {"mechanism": "price_fixing", "n_firms": 10, "n_tenders": 25, "seed": 5, **kw}
    return client.post("/api/simulate", json=body).json()


def test_score_includes_per_tender_screens_and_cv_rank(client):
    m = _market(client)
    r = client.post(
        "/api/score", json={"bids": m["bids"], "estimate": m["estimate"], "seed": 5}
    ).json()
    screens = r["tender_screens"]["screens"]
    assert set(screens) == {"cv", "skew", "kurt", "rd", "rdalt", "gap", "spread"}
    assert all(len(v) == 25 for v in screens.values())
    rank = r["tender_screens"]["cv_rank"]
    ranked = sorted(x for x in rank if x is not None)
    assert ranked == list(range(1, len(ranked) + 1))  # 1 = tightest, no ties or gaps
    tight = [i for i, x in enumerate(rank) if x == 1][0]
    cvs = [v for v in screens["cv"] if v is not None]
    assert screens["cv"][tight] == min(cvs)


def test_tenders_with_fewer_than_three_bids_have_no_screens(client):
    m = _market(client)
    bids = [row[:] for row in m["bids"]]
    bids[0] = [bids[0][0], bids[0][1]] + [None] * (len(bids[0]) - 2)
    r = client.post("/api/score", json={"bids": bids, "estimate": m["estimate"], "seed": 5}).json()
    assert r["tender_screens"]["screens"]["cv"][0] is None
    assert r["tender_screens"]["cv_rank"][0] is None


def _events(resp):
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")
    out = []
    for block in resp.text.strip().split("\n\n"):
        assert block.startswith("data: ")
        out.append(__import__("json").loads(block[len("data: ") :]))
    return out


def test_stream_matches_the_batch_checkpoints_and_ends_with_done(client):
    m = _market(client)
    payload = {"bids": m["bids"], "estimate": m["estimate"], "seed": 5}
    batch = client.post("/api/score", json=payload).json()
    ev = _events(client.post("/api/score/stream", json=payload))
    assert [e["type"] for e in ev] == ["screens"] + ["checkpoint"] * 16 + ["done"]  # tenders 10..25
    assert ev[0]["screens"] == batch["tender_screens"]["screens"]
    assert ev[0]["cv_rank"] == batch["tender_screens"]["cv_rank"]
    cps = ev[1:-1]
    assert [e["tenders"] for e in cps] == list(range(10, 26))
    assert all(e["ms"] >= 0 for e in cps)
    by_t = {e["tenders"]: e["scores"] for e in cps}
    for cp in batch["checkpoints"]:
        assert by_t[cp["tenders"]] == cp["scores"]
    assert by_t[25] == batch["final"]  # the last prefix is the whole market
    assert set(cps[0]["scores"]) == set(service.DESIGNS)


def test_stream_rejects_bad_markets_before_streaming(client):
    assert (
        client.post(
            "/api/score/stream", json={"bids": [[1.0] * 8] * 5, "estimate": [1.0] * 5}
        ).status_code
        == 422
    )
    bad = [[1.0] * 8 for _ in range(25)]
    bad[0][0] = -1.0
    assert (
        client.post("/api/score/stream", json={"bids": bad, "estimate": [1.0] * 25}).status_code
        == 422
    )


def test_tour_route_reports_a_missing_file_and_serves_a_present_one(client, tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "__file__", str(tmp_path / "app.py"))
    assert client.get("/api/tour").status_code == 404
    (tmp_path / "tour.json").write_text('{"stories": []}', encoding="utf-8")
    assert client.get("/api/tour").json() == {"stories": []}
