import json
from pathlib import Path

import numpy as np
import pytest

from aamas_upgrade import arms_race
from demo.backend import agent

RESULT = Path(__file__).resolve().parents[2] / "aamas_upgrade" / "results" / "arms_race.json"


def toy_row(params: dict) -> np.ndarray:
    """A market is just (is_cartel, cover_gap, inflation, seed) as a 'feature row'."""
    cover = params.get("cover")
    if cover is None:
        return np.array([0.0, 0.0, 0.0, params["seed"]])
    return np.array([1.0, cover["gap_hi"], cover["infl_hi"], params["seed"]])


class ToyRegulator:
    """Catches cartels whose cover gap is below a limit; learning from examples raises the limit."""

    def __init__(self, limit: float = 0.15):
        self.limit = limit
        self.updates: list[np.ndarray] = []

    def evaded(self, rows):
        rows = np.atleast_2d(rows)
        return ~(
            (rows[:, 0] == 1.0) & (rows[:, 1] < self.limit)
        )  # honest rows never alarm in this toy

    def update(self, new_rows):
        self.updates.append(new_rows)
        self.limit = max(
            self.limit, float(new_rows[:, 1].max()) + 0.01
        )  # now catches everything it saw

    def snapshot(self):
        return {"limit": self.limit}


def run(rounds=3, pulls=60, n=8, reg=None):
    return arms_race.run(
        toy_row,
        reg or ToyRegulator(),
        arms_race.RaceConfig(rounds=rounds, pulls=pulls, n_heldout=n),
    )


def test_the_log_has_one_entry_per_round_with_before_and_after_numbers():
    res = run()
    assert [r["round"] for r in res["rounds"]] == [1, 2, 3]
    for r in res["rounds"]:
        assert r["tries"] == 60 and r["examples_added"] == 60
        for key in ("vs_regulator_before_update", "vs_regulator_after_update"):
            assert set(r[key]) == {
                "regulator",
                "learned_cartel_evasion",
                "default_cartel_evasion",
                "honest_no_alarm",
            }
            assert all(0.0 <= r[key][k] <= 1.0 for k in r[key] if k != "regulator")
    assert len(arms_race.summary(res)) == 3


def test_the_regulator_is_updated_once_per_round_with_that_rounds_examples_only():
    reg = ToyRegulator()
    run(rounds=3, pulls=40, reg=reg)
    assert len(reg.updates) == 3
    assert all(len(u) == 40 for u in reg.updates)
    seeds = [set(u[:, 3]) for u in reg.updates]
    assert not (seeds[0] & seeds[1]) and not (seeds[1] & seeds[2])  # fresh markets every round


def test_the_cartel_learns_the_edge_then_the_regulator_closes_it():
    res = run(rounds=3, pulls=150)
    first = res["rounds"][0]
    assert first["best_arm"]["gap"] >= 0.15  # found the hole the toy regulator leaves
    assert first["vs_regulator_before_update"]["learned_cartel_evasion"] == 1.0
    assert (
        first["vs_regulator_after_update"]["learned_cartel_evasion"] < 1.0
        or first["best_arm"]["gap"] < 0.25
    )
    # honest markets are never alarmed by the toy regulator, before or after
    assert all(r["vs_regulator_after_update"]["honest_no_alarm"] == 1.0 for r in res["rounds"])


def test_held_out_markets_never_overlap_training_markets():
    seen_train: list[int] = []
    seen_held: list[int] = []

    def tracking_row(params):
        row = toy_row(params)
        (seen_train if params["seed"] < arms_race.CARTEL_HELD_SEED0 else seen_held).append(
            params["seed"]
        )
        return row

    arms_race.run(
        tracking_row, ToyRegulator(), arms_race.RaceConfig(rounds=2, pulls=30, n_heldout=5)
    )
    assert max(seen_train) < arms_race.CARTEL_HELD_SEED0 <= min(seen_held)
    assert len(seen_train) == len(set(seen_train))  # every training market is new
    assert (
        arms_race.HONEST_SEED0
        > arms_race.CARTEL_HELD_SEED0
        >= arms_race.TRAIN_SEED0 + 40 * arms_race.ROUND_STRIDE
    )


def test_too_many_rounds_or_tries_are_refused_before_any_market_is_built():
    built: list[dict] = []

    def row(params):
        built.append(params)
        return toy_row(params)

    for cfg in (
        arms_race.RaceConfig(rounds=41, pulls=10, n_heldout=2),
        arms_race.RaceConfig(rounds=2, pulls=1001, n_heldout=2),
    ):
        with pytest.raises(ValueError):
            arms_race.run(row, ToyRegulator(), cfg)
    assert built == []


def test_default_and_honest_held_out_rows_are_built_once():
    calls = {"default": 0, "honest": 0}

    def counting_row(params):
        if params["mechanism"] == "honest":
            calls["honest"] += 1
        elif params["cover"] == agent.DEFAULT_COVER:
            calls["default"] += 1
        return toy_row(params)

    arms_race.run(
        counting_row, ToyRegulator(), arms_race.RaceConfig(rounds=3, pulls=30, n_heldout=6)
    )
    assert calls == {"default": 6, "honest": 6}


def test_wilson_interval_behaves():
    lo, hi = arms_race.wilson(0.5, 100)
    assert lo < 0.5 < hi and hi - lo < 0.25
    assert arms_race.wilson(0.0, 0) == (0.0, 1.0)
    lo0, hi0 = arms_race.wilson(0.0, 60)
    assert lo0 == 0.0 and 0.0 < hi0 < 0.1


@pytest.mark.skipif(not RESULT.exists(), reason="arms_race.json has not been generated")
def test_the_recorded_result_is_internally_consistent():
    res = json.loads(RESULT.read_text(encoding="utf-8"))
    assert [r["round"] for r in res["rounds"]] == list(range(1, res["config"]["rounds"] + 1))
    for r in res["rounds"]:
        assert r["tries"] == res["config"]["pulls"] == r["examples_added"]
        assert sum(a["pulls"] for a in r["arms"]) == r["tries"]
        for key in ("vs_regulator_before_update", "vs_regulator_after_update"):
            for k in ("learned_cartel_evasion", "default_cartel_evasion", "honest_no_alarm"):
                assert 0.0 <= r[key][k] <= 1.0
    n = res["config"]["n_heldout"]
    # rates are shares of n held-out markets
    for r in res["rounds"]:
        for k in ("learned_cartel_evasion", "honest_no_alarm"):
            assert (r["vs_regulator_after_update"][k] * n) == pytest.approx(
                round(r["vs_regulator_after_update"][k] * n)
            )
    # the regulator's training set grows by exactly the examples it was shown
    sizes = [r["vs_regulator_after_update"]["regulator"]["n_train"] for r in res["rounds"]]
    assert all(b - a == res["config"]["pulls"] for a, b in zip(sizes, sizes[1:]))


def test_wide_grid_reaches_forty_percent_and_has_64_arms():
    arms = arms_race.wide_arms()
    assert len(arms) == 64
    assert max(a.inflation for a in arms) == 0.40 and max(a.gap for a in arms) == 0.40


def test_seed_shift_moves_every_seed_range_and_is_recorded():
    base = run(rounds=1, pulls=30)
    moved = arms_race.run(
        toy_row,
        ToyRegulator(),
        arms_race.RaceConfig(rounds=1, pulls=30, n_heldout=8, seed_shift=300_000),
    )
    for k in ("train_start", "cartel_held_out", "honest_held_out"):
        assert moved["seeds"][k] == base["seeds"][k] + 300_000
    assert moved["config"]["seed_shift"] == 300_000 and moved["config"]["grid"] == "small"


def test_wide_grid_run_records_the_grid_and_needs_more_tries_than_arms():
    res = arms_race.run(
        toy_row,
        ToyRegulator(),
        arms_race.RaceConfig(rounds=1, pulls=70, n_heldout=6, grid="wide"),
    )
    assert res["config"]["grid"] == "wide" and res["config"]["n_arms"] == 64
    assert len(res["rounds"][0]["arms"]) == 64


def test_unknown_grid_is_refused():
    with pytest.raises(ValueError):
        arms_race.run(toy_row, ToyRegulator(), arms_race.RaceConfig(rounds=1, pulls=5, grid="huge"))
