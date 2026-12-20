import json
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient
from test_arms_race import ToyRegulator, toy_row

from aamas_upgrade import arms_race, live_race
from aamas_upgrade.backend import app as upgrade
from demo.backend import agent


def toy_rows(params):
    return np.array([toy_row(p) for p in params])


def run(rounds=2, tries=48, heldout=12, seed=0, reg=None):
    cfg = live_race.LiveConfig(rounds=rounds, tries=tries, heldout=heldout, seed=seed)
    return list(live_race.run_live(toy_rows, reg or ToyRegulator(), cfg))


def test_untried_settings_come_first_in_grid_order_then_the_largest_bounds_without_repeats():
    arms = agent.all_arms()
    scale = max(a.overcharge for a in arms)
    pulls, total = [0] * 25, [0.0] * 25
    assert live_race.ucb_batch(pulls, total, scale, 12) == list(range(12))
    pulls[:12] = [1] * 12
    assert live_race.ucb_batch(pulls, total, scale, 12) == list(range(12, 24))
    pulls = [1] * 25
    total[7] = 1.0  # one setting paid well: it has the largest bound
    batch = live_race.ucb_batch(pulls, total, scale, 12)
    assert batch[0] == 7 and len(set(batch)) == 12


def test_a_run_streams_start_then_per_round_learning_retraining_and_a_round_summary():
    ev = run(rounds=2, tries=48)
    kinds = [e["type"] for e in ev]
    assert kinds[0] == "start" and kinds[-1] == "done"
    per_round = ["round_start"] + ["learning"] * 4 + ["retraining", "round"]
    assert kinds[1:-1] == per_round * 2
    learning = [e for e in ev if e["type"] == "learning" and e["round"] == 1]
    assert [e["tries_done"] for e in learning] == [12, 24, 36, 48]
    assert learning[1]["settings_tried"] == 24 and learning[3]["settings_tried"] == 25
    assert ev[0] == {
        "type": "start",
        "rounds": 2,
        "tries": 48,
        "batch": 12,
        "heldout": 12,
        "arms": 25,
    }


def test_the_regulator_is_updated_once_per_round_with_exactly_that_rounds_markets():
    reg = ToyRegulator()
    run(rounds=3, tries=36, reg=reg)
    assert [len(u) for u in reg.updates] == [36, 36, 36]
    seeds = [set(u[:, 3].astype(int)) for u in reg.updates]
    assert seeds[0].isdisjoint(seeds[1]) and seeds[1].isdisjoint(seeds[2])


def test_round_summaries_report_the_cartel_before_and_after_and_the_two_controls():
    ev = [e for e in run(rounds=2, tries=48) if e["type"] == "round"]
    for e in ev:
        for side in ("before", "after"):
            assert set(e[side]) == {
                "learned_cartel_evasion",
                "default_cartel_evasion",
                "honest_no_alarm",
            }
            assert all(0.0 <= v <= 1.0 for v in e[side].values())
        assert e["examples_added"] == 48 and {"inflation", "gap"} == set(e["best_arm"])
    assert (
        ev[0]["before"]["honest_no_alarm"] == 1.0
    )  # the toy regulator never alarms on honest markets


def test_the_toy_cartel_finds_a_gap_the_toy_regulator_misses_and_the_regulator_then_closes_it():
    ev = [e for e in run(rounds=3, tries=72) if e["type"] == "round"]
    assert ev[0]["before"]["learned_cartel_evasion"] == 1.0  # a wide cover gap evades
    assert ev[-1]["after"]["learned_cartel_evasion"] <= ev[0]["before"]["learned_cartel_evasion"]


def seeds_used(seed):
    """Every (kind, market seed) a run asks for, with kind 'honest' or 'cartel'."""
    used = []

    def spy(params):
        used.extend(
            (("honest" if p["mechanism"] == "honest" else "cartel"), p["seed"]) for p in params
        )
        return toy_rows(params)

    cfg = live_race.LiveConfig(rounds=2, tries=36, heldout=12, seed=seed)
    list(live_race.run_live(spy, ToyRegulator(), cfg))
    return used


def test_honest_and_training_seeds_never_overlap_and_every_run_sits_above_the_recorded_runs():
    used = seeds_used(3)
    floor = live_race.SEED_BASE + 3 * 100_000
    assert min(s for _, s in used) >= floor
    honest = {s for k, s in used if k == "honest"}
    cartel = [s for k, s in used if k == "cartel"]
    assert len(honest) == 12 and honest.isdisjoint(cartel)
    train = [s for s in cartel if s < floor + arms_race.CARTEL_HELD_SEED0]
    assert len(train) == 2 * 36 and len(set(train)) == len(
        train
    )  # every try gets its own fresh market


def test_two_visitor_seeds_use_entirely_different_markets():
    a = {s for _, s in seeds_used(3)}
    b = {s for _, s in seeds_used(4)}
    assert a.isdisjoint(b)


def test_the_same_run_gives_the_same_events():
    assert run(seed=1) == run(seed=1)


def test_unsafe_settings_are_refused():
    for bad in (
        dict(rounds=0),
        dict(rounds=7),
        dict(tries=40),
        dict(tries=24),
        dict(tries=156),
        dict(heldout=8),
        dict(heldout=48),
        dict(seed=10),
    ):
        cfg = live_race.LiveConfig(**{"rounds": 2, "tries": 48, "heldout": 12, "seed": 0, **bad})
        with pytest.raises(ValueError):
            live_race.validate(cfg)


@pytest.fixture()
def client(monkeypatch):
    upgrade.live_release()
    monkeypatch.setattr(upgrade, "race_regulator", lambda: ToyRegulator())
    monkeypatch.setattr(live_race, "parallel_rows", toy_rows)
    yield TestClient(upgrade.app)
    upgrade.live_release()


def sse(response):
    return [
        json.loads(line[6:]) for line in response.text.splitlines() if line.startswith("data: ")
    ]


def test_the_endpoint_streams_a_race_with_the_recorded_reference_in_its_start_event(client):
    r = client.post("/api/armsrace/live", json={"rounds": 1, "tries": 36, "heldout": 12, "seed": 0})
    assert r.status_code == 200
    ev = sse(r)
    assert ev[0]["type"] == "start" and "recorded" in ev[0] and ev[-1]["type"] == "done"
    if ev[0]["recorded"] is not None:
        assert set(ev[0]["recorded"]) == {
            "n_runs",
            "evasion_vs_original",
            "evasion_after_last_update",
            "default_after_last",
            "honest_quiet_last",
        }
    assert upgrade.live_take()  # the slot was freed
    upgrade.live_release()


def test_the_endpoint_refuses_unsafe_settings_and_a_second_race_while_one_runs(client):
    assert client.post("/api/armsrace/live", json={"tries": 40}).status_code == 422
    assert client.post("/api/armsrace/live", json={"rounds": 9}).status_code == 422
    assert upgrade.live_take()
    r = client.post("/api/armsrace/live", json={"rounds": 1, "tries": 36})
    assert r.status_code == 429 and "another live run" in r.json()["detail"]
    upgrade._LIVE["until"] = time.time() - 1
    assert (
        client.post(
            "/api/armsrace/live", json={"rounds": 1, "tries": 36, "heldout": 12}
        ).status_code
        == 200
    )


def test_a_failure_inside_the_race_is_reported_in_the_stream_and_frees_the_slot(
    client, monkeypatch
):
    def boom(params):
        raise RuntimeError("worker died")

    monkeypatch.setattr(live_race, "parallel_rows", boom)
    ev = sse(client.post("/api/armsrace/live", json={"rounds": 1, "tries": 36, "heldout": 12}))
    assert ev[-1] == {"type": "error", "detail": "worker died"}
    assert upgrade.live_take()
    upgrade.live_release()


def test_the_recorded_reference_is_none_without_the_repeats_file(monkeypatch, tmp_path):
    monkeypatch.setattr(upgrade, "RESULTS", tmp_path)
    assert upgrade.recorded_race_reference() is None
    (tmp_path / "arms_race_repeats.json").write_text(json.dumps({"grids": {}}), encoding="utf-8")
    assert upgrade.recorded_race_reference() is None


def test_a_frozen_regulator_keeps_the_signal_groups_rl_screens_chose_and_refits_its_model():
    from aamas_upgrade.real import RealRegulator
    from bidrig.features import TABLE_FEATURES

    r = np.random.default_rng(5)
    X = r.normal(size=(120, len(TABLE_FEATURES)))
    y = (np.arange(120) % 3 == 0).astype(int)
    X[y == 1, TABLE_FEATURES.index("lit_cv_mean")] -= 1.5
    reg = RealRegulator(X, y, r.normal(size=(60, len(TABLE_FEATURES))), freeze_rl_selection=True)
    arm, gbm, thr = (
        reg.models["bandit_selected_boosting"].arm,
        reg.models["bandit_selected_boosting"]._gbm,
        dict(reg.thr),
    )
    new = r.normal(size=(24, len(TABLE_FEATURES)))
    new[:, TABLE_FEATURES.index("lit_cv_mean")] += 1.0
    reg.update(new)
    assert reg.models["bandit_selected_boosting"].arm == arm  # the selection was not re-run
    assert (
        reg.models["bandit_selected_boosting"]._gbm is not gbm
    )  # but the model was refitted on all the data
    assert reg.thr != thr and len(reg.y) == 144 and reg.y[-24:].all()
