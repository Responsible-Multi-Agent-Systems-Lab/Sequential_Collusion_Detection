import json

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade import real_tenders as rt
from aamas_upgrade.backend import app as upgrade
from bidrig.realdata import DATASETS, PTE

N_TENDERS = 45
N_FIRMS = 30


def synthetic(name: str, seed: int) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = []
    for t in range(N_TENDERS):
        firms = rng.choice(N_FIRMS, size=int(rng.integers(6, 10)), replace=False)
        bids = 100 * rng.uniform(0.8, 1.1, len(firms))
        win = firms[int(np.argmin(bids))]
        for f, b in zip(firms, bids):
            rows.append(
                {
                    "Tender": t + 1,
                    "Date": 1000 + t,
                    "Competitors": int(f) + 1,
                    "Bid_value": float(b) / DATASETS[name]["price_scale"],
                    PTE: 100.0,
                    "Collusive_competitor_original": int(f < 4),
                    "Collusive_competitor": int(t < 20),
                    "Winner": int(f == win),
                }
            )
    return pd.DataFrame(rows)


@pytest.fixture()
def files(tmp_path, monkeypatch):
    for i, name in enumerate(rt.COUNTRIES):
        synthetic(name, i).to_csv(tmp_path / DATASETS[name]["file"], index=False)
    monkeypatch.setenv("BIDRIG_REAL_DATA", str(tmp_path))
    rt._country.cache_clear()
    yield tmp_path
    rt._country.cache_clear()


def test_the_files_are_found_or_reported_missing(files, tmp_path, monkeypatch):
    assert rt.available()
    monkeypatch.setenv("BIDRIG_REAL_DATA", str(tmp_path / "nowhere"))
    assert not rt.available()


def test_summary_describes_each_country_and_every_window(files):
    s = rt.summary()
    assert set(s) == {"italy", "brazil", "japan"}
    it = s["italy"]
    assert it["tenders"] == N_TENDERS and it["window"] == 30 and it["stride"] == 5
    assert it["window_starts"] == [0, 5, 10, 15]
    assert len(it["window_collusive_share"]) == 4
    assert it["window_collusive_share"][0] == pytest.approx(20 / 30)
    assert it["window_collusive_share"][3] == pytest.approx(5 / 30)
    assert "average-bid" in it["format"] and "first price" in s["brazil"]["format"]


def test_the_stage_keeps_the_most_frequent_bidders_and_the_rest_are_kept_in_column_order():
    bids = np.array(
        [[1.0, np.nan, 2.0, np.nan], [1.0, 3.0, np.nan, np.nan], [1.0, np.nan, 2.0, 4.0]]
    )
    shown, rest = rt.display_columns(bids, k=2)
    assert shown == [0, 2] and rest == [1, 3]


def test_a_window_has_a_stage_version_and_a_full_version_for_the_detectors(files):
    w = rt.window_market("brazil", 5)
    m, sc, info = w["market"], w["scoring"], w["info"]
    assert m["mechanism"] == "real_brazil" and m["n_tenders"] == 30
    assert m["n_firms"] == rt.SHOWN_FIRMS + 1 == len(m["labels"]) == len(m["bids"][0])
    assert m["labels"][-1].startswith("others (")
    assert len(sc["bids"]) == 30 and len(sc["bids"][0]) == info["firms_in_window"] > rt.SHOWN_FIRMS
    assert sc["seed"] == 5 and sc["estimate"] == m["estimate"]
    for t in range(30):
        true_count = sum(x is not None for x in sc["bids"][t])
        assert m["n_bids"][t] == true_count
        assert m["bids"][t][m["winners"][t]] is not None  # the winner always has a drawn bid
    assert (
        m["truth"]["active"] == [True] * 15 + [False] * 15
    )  # tenders 6..20 are labelled collusive
    assert m["truth"]["collusive"] is True  # 15 of 30 tenders labelled: a half counts as collusive
    assert info["labelled_collusive_tenders"] == 15 and info["firms_shown"] == rt.SHOWN_FIRMS


def test_firm_labels_are_the_ids_in_the_file_and_members_are_flagged(files):
    w = rt.window_market("italy", 0)
    m = w["market"]
    assert all(lab.startswith("#") for lab in m["labels"][:-1])
    ids = {int(lab[1:]) for lab in m["labels"][:-1]}
    members = {int(m["labels"][j][1:]) for j in m["truth"]["members"]}
    assert (
        members and members <= ids and all(1 <= i <= 4 for i in members)
    )  # firms 1..4 are the members


def test_bad_starts_are_refused(files):
    for bad in (-5, 3, 20):
        with pytest.raises(ValueError):
            rt.window_market("italy", bad)
    with pytest.raises(ValueError):
        rt.window_market("spain", 0)


def test_a_finished_window_is_cached_and_replayed_without_scoring_again(
    files, tmp_path, monkeypatch
):
    monkeypatch.setattr(rt, "CACHE_DIR", tmp_path / "cache")
    calls = []

    def fake_score(args):
        bids, est, seed, t = args
        calls.append(t)
        return (
            t,
            {"full_signal_boosting": {"score": 0.1 * t, "threshold": 1.0, "alarm": False}},
            1.0,
        )

    class Serial:
        def map(self, f, jobs):
            return map(f, jobs)

    monkeypatch.setattr(rt, "score_prefix", fake_score)
    monkeypatch.setattr(rt, "_pool", lambda: Serial())
    bids = np.ones((30, 3))
    first = list(
        rt.stream_window("italy", 5, bids, np.ones(30), {"screens": {}, "cv_rank": []}, 10)
    )
    assert [e["type"] for e in first] == ["screens"] + ["checkpoint"] * 21 + ["done"]
    assert [e["tenders"] for e in first[1:-1]] == list(range(10, 31)) and calls == list(
        range(10, 31)
    )
    assert rt.cache_path("italy", 5).exists()
    monkeypatch.setattr(
        rt, "_pool", lambda: (_ for _ in ()).throw(AssertionError("must not score again"))
    )
    assert list(rt.stream_window("italy", 5, bids, np.ones(30), {}, 10)) == first


@pytest.fixture()
def client(files):
    return TestClient(upgrade.app)


def test_the_summary_endpoint_adds_the_logged_scores_and_the_source(client, monkeypatch):
    monkeypatch.setattr(
        upgrade.scoreboard_mod, "real_values", lambda: {("CV screen (credited)", "italy"): 0.7}
    )
    r = client.get("/api/real/summary").json()
    assert r["available"] and r["scores"] == {"CV screen (credited)|italy": 0.7}
    assert "Garcia Rodriguez" in r["source"] and set(r["countries"]) == {"italy", "brazil", "japan"}


def test_the_summary_endpoint_still_works_when_logged_results_are_missing(client, monkeypatch):
    def boom():
        raise FileNotFoundError("no results")

    monkeypatch.setattr(upgrade.scoreboard_mod, "real_values", boom)
    assert client.get("/api/real/summary").json()["scores"] == {}


def test_without_the_files_the_summary_says_so_and_windows_are_404(client, monkeypatch, tmp_path):
    monkeypatch.setenv("BIDRIG_REAL_DATA", str(tmp_path / "nowhere"))
    s = client.get("/api/real/summary").json()
    assert s == {"available": False, "data_dir": str(tmp_path / "nowhere")}
    assert (
        client.get("/api/real/window", params={"country": "italy", "start": 0}).status_code == 404
    )


def test_the_window_endpoint_validates_and_returns_both_versions(client):
    ok = client.get("/api/real/window", params={"country": "japan", "start": 10}).json()
    assert set(ok) == {"market", "scoring", "info"}
    assert (
        client.get("/api/real/window", params={"country": "japan", "start": 7}).status_code == 422
    )


def test_the_stream_endpoint_forwards_events_and_checks_the_market(client, monkeypatch):
    sent = {}

    def fake_stream(country, start, bids, est, screens, min_t):
        sent.update(country=country, start=start, shape=bids.shape)
        yield {"type": "screens", **screens}
        yield {"type": "done", "tenders": bids.shape[0]}

    monkeypatch.setattr(upgrade.real_tenders, "stream_window", fake_stream)
    w = rt.window_market("brazil", 0)
    r = client.post("/api/real/stream", json={**w["scoring"], "country": "brazil"})
    events = [json.loads(line[6:]) for line in r.text.splitlines() if line.startswith("data: ")]
    assert events[0]["type"] == "screens" and events[-1] == {"type": "done", "tenders": 30}
    assert sent["country"] == "brazil" and sent["start"] == 0 and sent["shape"][0] == 30
    assert (
        client.post("/api/real/stream", json={**w["scoring"], "country": "spain"}).status_code
        == 422
    )
    assert (
        client.post(
            "/api/real/stream", json={"bids": [[1.0]], "estimate": [1.0], "country": "italy"}
        ).status_code
        == 422
    )
