import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from demo.backend import agent
from demo.backend import app as app_module

POLICY = Path(__file__).resolve().parents[1] / "demo" / "backend" / "agent_policy.json"


def wide_cover_evades(params: dict) -> bool:
    """A toy regulator: it only catches cartels whose cover bids sit close together."""
    return params["cover"]["gap_hi"] >= 0.15


def test_an_arm_describes_its_cover_ranges_and_overcharge():
    a = agent.Arm(0.10, 0.08)
    assert a.cover() == {"infl_lo": 0.05, "infl_hi": 0.10, "gap_lo": 0.04, "gap_hi": 0.08}
    assert a.overcharge == pytest.approx(0.075)  # mean of the uniform range [0.05, 0.10]
    p = a.params(7)
    assert (
        p["mechanism"] == "cover_bidding"
        and p["seed"] == 7
        and p["cartel_size"] == agent.CARTEL_SIZE
    )
    assert p["n_firms"] == agent.N_FIRMS and p["n_tenders"] == agent.N_TENDERS


def test_the_grid_covers_every_inflation_and_gap():
    arms = agent.all_arms()
    assert len(arms) == len(agent.INFLATIONS) * len(agent.GAPS)
    assert len(set(arms)) == len(arms)


def test_reward_is_the_overcharge_only_when_undetected():
    a = agent.Arm(0.25, 0.25)
    assert agent.reward(a, True) == pytest.approx(0.1875)
    assert agent.reward(a, False) == 0.0


def test_learning_tries_every_arm_then_settles_on_the_best_undetected_one():
    res = agent.learn(wide_cover_evades, rounds=400, seed_start=1000)
    arms = agent.all_arms()
    assert len(res["trajectory"]) == 400
    assert [t["round"] for t in res["trajectory"]] == list(range(1, 401))
    assert all(s["pulls"] >= 1 for s in res["arms"])
    assert sum(s["pulls"] for s in res["arms"]) == 400
    best = arms[res["best"]]
    assert best.gap >= 0.15 and best.inflation == 0.25  # evades, and pays the most
    # arms that never evade earn nothing
    assert all(s["mean_reward"] == 0.0 for s in res["arms"] if s["gap"] < 0.15)


def test_learning_is_deterministic_and_uses_fresh_seeds_each_round():
    seen: list[int] = []

    def evade(params):
        seen.append(params["seed"])
        return wide_cover_evades(params)

    a = agent.learn(evade, rounds=60, seed_start=1000)
    assert seen == list(range(1000, 1060))
    assert a == agent.learn(wide_cover_evades, rounds=60, seed_start=1000)


def test_evaluate_reports_evasion_rate_and_expected_overcharge():
    arm = agent.Arm(0.25, 0.25)
    out = agent.evaluate(wide_cover_evades, arm.params, range(5000, 5010))
    assert out["n"] == 10 and out["evasion_rate"] == 1.0
    assert out["overcharge_if_undetected"] == pytest.approx(0.1875)
    assert out["mean_overcharge"] == pytest.approx(0.1875)
    caught = agent.evaluate(lambda p: False, arm.params, range(5000, 5004))
    assert caught["evasion_rate"] == 0.0 and caught["mean_overcharge"] == 0.0


def test_default_cartel_uses_the_setup_sheet_defaults():
    p = agent.default_params(3)
    assert p["cover"] == agent.DEFAULT_COVER and p["seed"] == 3


@pytest.mark.skipif(not POLICY.exists(), reason="agent_policy.json has not been generated")
class TestRecordedPolicy:
    pol = json.loads(POLICY.read_text(encoding="utf-8")) if POLICY.exists() else {}

    def test_it_is_consistent_with_its_own_trajectory(self):
        pol = self.pol
        arms = agent.all_arms()
        assert len(pol["arms"]) == len(arms)
        assert (
            sum(a["pulls"] for a in pol["arms"])
            == len(pol["trajectory"])
            == pol["generated_with"]["rounds"]
        )
        for k, a in enumerate(pol["arms"]):
            mine = [t for t in pol["trajectory"] if t["arm"] == k]
            assert a["pulls"] == len(mine)
            assert a["evasion_rate"] == pytest.approx(
                sum(t["evaded"] for t in mine) / max(len(mine), 1)
            )
            assert a["overcharge"] == pytest.approx(0.75 * a["inflation"])
        assert all(t["reward"] == 0.0 or t["evaded"] for t in pol["trajectory"])

    def test_the_chosen_arm_and_its_parameters_match(self):
        pol = self.pol
        best = agent.all_arms()[pol["best"]]
        assert pol["best_params"] == best.cover()
        assert pol["arms"][pol["best"]]["pulls"] >= 3

    def test_held_out_markets_were_never_trained_on(self):
        pol = self.pol
        lo = pol["generated_with"]["train_seed_start"]
        hi = lo + pol["generated_with"]["rounds"] - 1
        h_lo, h_hi = pol["heldout"]["seeds"]
        assert hi < h_lo <= h_hi
        for name in ("default_cartel", "learned_cartel"):
            ev = pol["heldout"][name]
            assert ev["n"] == h_hi - h_lo + 1
            assert 0.0 <= ev["evasion_rate"] <= 1.0
            assert ev["mean_overcharge"] == pytest.approx(
                ev["evasion_rate"] * ev["overcharge_if_undetected"]
            )

    def test_the_stated_definition_is_present(self):
        d = self.pol["definition"]
        assert "proxy" in d["reward"] and "four detectors" in d["regulator"]


def test_route_reports_missing_and_present_policy(monkeypatch, tmp_path):
    client = TestClient(app_module.app)
    monkeypatch.setattr(app_module, "__file__", str(tmp_path / "app.py"))
    assert client.get("/api/agent").status_code == 404
    (tmp_path / "agent_policy.json").write_text('{"best": 1}', encoding="utf-8")
    assert client.get("/api/agent").json() == {"best": 1}
