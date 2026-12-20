import json
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from aamas_upgrade import defect
from aamas_upgrade.backend import app as upgrade
from bidrig.features import TABLE_FEATURES
from demo.backend import service


def test_train_steps_yields_after_every_episode_and_freezes_the_cartel_at_the_end():
    seen = []
    cartel = None
    for e, cartel, market, log in defect.train_steps(3, 6, seed=1):
        seen.append((e, cartel.learn, len(log.tenders)))
    assert [s[0] for s in seen] == list(range(6))
    assert all(s[1] for s in seen[:-1]) and all(s[2] == 30 for s in seen)
    assert cartel.learn is False and cartel.eps == 0.0


def test_train_and_train_steps_learn_exactly_the_same_thing():
    a = defect.train(3, 25, seed=2)
    b = None
    for _, b, _, _ in defect.train_steps(3, 25, seed=2):
        pass
    assert all(np.array_equal(x.q, y.q) for x, y in zip(a.learners, b.learners))


def test_q_summary_reports_comply_and_defect_values_for_the_winner_and_a_cover_member():
    cartel = defect.train(0, 30, seed=0)
    q = defect.q_summary(cartel)
    assert set(q) == {"winner", "cover"} and all(len(v) == 2 for v in q.values())
    expected = np.mean([lrn.q[defect.state_index(1, False)] for lrn in cartel.learners], axis=0)
    assert q["cover"] == pytest.approx(list(expected))


def body(**kw):
    return upgrade.LiveDefectionBody(
        **{"punish": 3, "size": 4, "episodes": 50, "alarm": False, **kw}
    )


def test_a_live_run_streams_start_progress_result_and_done_in_order():
    events = list(upgrade.live_defection_events(body()))
    kinds = [e["type"] for e in events]
    assert kinds[0] == "start" and kinds[-3:] == ["evaluating", "result", "done"]
    progress = [e for e in events if e["type"] == "progress"]
    assert [p["episode"] for p in progress] == [10, 20, 30, 40, 50]
    for p in progress:
        assert 0.0 <= p["defection_rate"] <= 1.0 and 0.0 <= p["war_share"] <= 1.0 and p["price"] > 0
        assert set(p["q"]) == {"winner", "cover"}
    assert progress[0]["epsilon"] > progress[-1]["epsilon"]
    result = next(e for e in events if e["type"] == "result")
    assert result["n"] == 20 and len(result["timelines"]) == 3 and "alarm_rate" not in result


def test_the_same_seed_gives_the_same_run_and_another_seed_a_different_one():
    a = list(upgrade.live_defection_events(body(seed=1)))
    b = list(upgrade.live_defection_events(body(seed=1)))
    c = list(upgrade.live_defection_events(body(seed=2)))
    assert a == b and a != c


def test_without_enforcement_there_is_never_a_price_war():
    events = list(upgrade.live_defection_events(body(punish=0)))
    assert all(e["war_share"] == 0.0 for e in events if e["type"] == "progress")


@pytest.fixture(scope="module")
def store():
    r = np.random.default_rng(11)
    n = 300
    X = r.normal(size=(n, len(TABLE_FEATURES)))
    y = (np.arange(n) % 4 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    return service.ModelStore.fit(X, y, r.normal(size=(120, len(TABLE_FEATURES))))


def test_with_detectors_the_result_includes_their_alarm_rate_on_twelve_markets(store):
    events = list(upgrade.live_defection_events(body(alarm=True), store=store))
    result = next(e for e in events if e["type"] == "result")
    assert result["n"] == 12 and 0.0 <= result["alarm_rate"] <= 1.0


def test_the_recorded_study_is_offered_as_a_reference_for_the_same_setting(tmp_path, monkeypatch):
    f = tmp_path / "defection.json"
    runs = [
        {
            "size": 4,
            "punish": 3,
            "defection_rate": d,
            "war_share": 0.6,
            "price": 0.98,
            "alarm_rate": 0.3,
        }
        for d in (0.5, 0.7)
    ] + [{"size": 12, "punish": 3, "defection_rate": 1.0, "war_share": 0.7, "price": 0.97}]
    f.write_text(json.dumps({"runs": runs}), encoding="utf-8")
    monkeypatch.setattr(upgrade, "defection_path", lambda: f)
    ref = upgrade.recorded_reference(4, 3)
    assert ref["n_runs"] == 2 and ref["defection_rate"] == {
        "mean": pytest.approx(0.6),
        "min": 0.5,
        "max": 0.7,
    }
    assert upgrade.recorded_reference(4, 7) is None  # a setting the study did not run
    monkeypatch.setattr(upgrade, "defection_path", lambda: tmp_path / "missing.json")
    assert upgrade.recorded_reference(4, 3) is None


@pytest.fixture()
def client():
    upgrade.live_release()
    yield TestClient(upgrade.app)
    upgrade.live_release()


def sse(response):
    return [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
    ]


def test_the_endpoint_streams_a_run_and_frees_the_slot_afterwards(client):
    r = client.post(
        "/api/defection/live", json={"punish": 3, "size": 4, "episodes": 50, "alarm": False}
    )
    assert r.status_code == 200
    events = sse(r)
    assert events[0]["type"] == "start" and events[-1]["type"] == "done"
    assert upgrade.live_take()  # the slot was released
    upgrade.live_release()


def test_only_one_live_run_at_a_time_and_a_stuck_slot_expires(client, monkeypatch):
    assert upgrade.live_take()
    r = client.post("/api/defection/live", json={"punish": 3, "size": 4, "episodes": 50})
    assert r.status_code == 429 and "another live run" in r.json()["detail"]
    upgrade._LIVE["until"] = time.time() - 1  # the run never finished and its time ran out
    assert (
        client.post(
            "/api/defection/live", json={"punish": 3, "size": 4, "episodes": 50, "alarm": False}
        ).status_code
        == 200
    )


def test_out_of_range_requests_are_refused(client):
    for bad in (
        {"punish": 31},
        {"punish": -1},
        {"punish": 3, "size": 5},
        {"punish": 3, "episodes": 10},
        {"punish": 3, "episodes": 601},
    ):
        assert client.post("/api/defection/live", json=bad).status_code == 422


def test_a_failure_while_training_is_reported_in_the_stream_and_frees_the_slot(client, monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("training broke")
        yield  # pragma: no cover

    monkeypatch.setattr(upgrade.defect_mod, "train_steps", boom)
    events = sse(
        client.post(
            "/api/defection/live", json={"punish": 3, "size": 4, "episodes": 50, "alarm": False}
        )
    )
    assert events[-1] == {"type": "error", "detail": "training broke"}
    assert upgrade.live_take()
    upgrade.live_release()
