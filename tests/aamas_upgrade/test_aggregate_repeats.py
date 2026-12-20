import pytest

from aamas_upgrade import aggregate_repeats as agg
from aamas_upgrade import arms_race
from test_arms_race import ToyRegulator, toy_row


def toy_result(grid="small", shift=0, rounds=3):
    return arms_race.run(
        toy_row,
        ToyRegulator(),
        arms_race.RaceConfig(rounds=rounds, pulls=70, n_heldout=8, grid=grid, seed_shift=shift),
    )


def test_per_run_picks_first_last_and_later_rounds():
    res = toy_result()
    p = agg.per_run(res)
    r = res["rounds"]
    assert p["evasion_vs_original"] == r[0]["vs_regulator_before_update"]["learned_cartel_evasion"]
    assert (
        p["evasion_after_last_update"]
        == r[-1]["vs_regulator_after_update"]["learned_cartel_evasion"]
    )
    later = [x["vs_regulator_after_update"]["learned_cartel_evasion"] for x in r[1:]]
    assert p["evasion_mean_rounds_2_on"] == pytest.approx(sum(later) / len(later))
    assert p["rounds"] == 3 and p["grid"] == "small"


def test_aggregate_groups_by_grid_and_keeps_every_run():
    out = agg.aggregate([toy_result(shift=0), toy_result(shift=100_000), toy_result("wide", 0)])
    assert set(out["grids"]) == {"small", "wide"}
    assert out["grids"]["small"]["n_runs"] == 2 and out["grids"]["wide"]["n_runs"] == 1
    s = out["grids"]["small"]["spread"]["evasion_after_last_update"]
    assert s["min"] <= s["mean"] <= s["max"]
    assert out["grids"]["wide"]["spread"]["honest_quiet_last"]["sd"] is None  # one run: no spread


def test_spread_of_known_values():
    s = agg.spread([0.2, 0.4, 0.6])
    assert s["mean"] == pytest.approx(0.4) and s["min"] == 0.2 and s["max"] == 0.6
    assert s["sd"] == pytest.approx(0.2)
