import numpy as np
import pytest

from aamas_upgrade import defect
from bidrig.simulator import TenderContext

EST = 100.0
COST = np.array([60.0, 70.0, 80.0, 65.0])  # firm 0 is the cheapest member
HONEST = COST * 1.1
PARAMS = {
    "members": np.array([0, 1, 2]),
    "infl_lo": 0.10,
    "infl_hi": 0.10,
    "gap_lo": 0.05,
    "gap_hi": 0.05,
}


def ctx(t=0):
    bids = np.append(HONEST[:3], HONEST[3])  # firm 3 is an outsider bidding honestly
    return TenderContext(
        t,
        30,
        EST,
        COST,
        HONEST.copy(),
        np.ones(4, dtype=bool),
        bids.copy(),
        np.random.default_rng(t),
    )


class Scripted(defect.LearningCartel):
    """Cartel whose slots play a given list of actions each tender."""

    def __init__(self, plan, **kw):
        super().__init__(**kw)
        self.plan = list(plan)

    def _actions(self, states, war):
        return list(self.plan.pop(0)) if self.plan else [defect.COMPLY] * len(states)


def start(mech):
    mech.init_state(None, PARAMS, None)
    return {}


def test_everyone_complying_shares_the_designated_winners_margin_equally():
    m = Scripted([], punish=3, size=3, n_firms=4)
    start(m)
    bids, active = m.apply(ctx(), None, PARAMS, {})
    assert active and m.log.tenders == ["C"]
    assert bids[0] == pytest.approx(HONEST[0] * 1.10)
    assert bids[1] > bids[0] and bids[2] > bids[0]  # cover bids sit above the designated winner
    margin = (
        bids[0] - COST[0]
    ) / EST  # firm 3 (outsider) bids 71.5, the rigged bid is 72.6, so the outsider wins
    assert np.nanargmin(bids) == 3
    assert m.log.reward.sum() == 0.0  # an outsider won: the cartel earns nothing
    assert margin > 0


def test_when_the_cartel_wins_the_margin_is_split_among_compliant_members():
    p = {
        **PARAMS,
        "infl_lo": 0.0,
        "infl_hi": 0.0,
    }  # no inflation: the designated winner beats the outsider
    m = Scripted([], punish=3, size=3, n_firms=4)
    start(m)
    bids, _ = m.apply(ctx(), None, p, {})
    assert np.nanargmin(bids) == 0
    assert m.log.reward == pytest.approx([(bids[0] - COST[0]) / EST / 3] * 3)


def test_a_cover_member_who_defects_undercuts_wins_keeps_its_margin_and_triggers_a_price_war():
    p = {**PARAMS, "infl_lo": 0.30, "infl_hi": 0.30}  # a big inflation leaves room to undercut
    m = Scripted([[defect.COMPLY, defect.DEFECT, defect.COMPLY]], punish=2, size=3, n_firms=4)
    start(m)
    c = ctx()
    c.part[3] = False  # no outsider bids this tender
    c.bids[3] = np.nan
    bids, active = m.apply(c, None, p, {})
    assert not active and m.log.tenders == ["D"] and m.log.punish_left == 2
    target = HONEST[0] * 1.30
    assert bids[1] == pytest.approx(max(target * defect.UNDERCUT, COST[1] * defect.COST_FLOOR))
    assert bids[1] < target  # it undercuts the designated winner
    assert np.nanargmin(bids) == 1
    assert m.log.reward == pytest.approx([0.0, (bids[1] - COST[1]) / EST, 0.0])


def test_the_price_war_lasts_exactly_punish_tenders_and_members_bid_honestly_in_it():
    m = Scripted([[defect.DEFECT, defect.COMPLY, defect.COMPLY]], punish=2, size=3, n_firms=4)
    start(m)
    m.apply(ctx(0), None, PARAMS, {})
    for t in (1, 2):
        bids, active = m.apply(ctx(t), None, PARAMS, {})
        assert not active
        assert bids[:3] == pytest.approx(HONEST[:3])
    m.apply(ctx(3), None, PARAMS, {})
    assert m.log.tenders == ["D", "P", "P", "C"]


def test_no_enforcement_means_no_price_war():
    m = Scripted([[defect.DEFECT, defect.COMPLY, defect.COMPLY]], punish=0, size=3, n_firms=4)
    start(m)
    m.apply(ctx(0), None, PARAMS, {})
    m.apply(ctx(1), None, PARAMS, {})
    assert m.log.tenders == ["D", "C"]


def test_a_tender_with_fewer_than_two_members_present_is_left_honest():
    m = Scripted([], punish=3, size=3, n_firms=4)
    start(m)
    c = ctx()
    c.part[:] = [True, False, False, True]
    bids, active = m.apply(c, None, PARAMS, {})
    assert not active and m.log.tenders == ["-"]


def test_learners_update_from_the_previous_tender_once_the_next_state_is_known():
    m = Scripted([[defect.COMPLY] * 3] * 3, punish=3, size=3, n_firms=4, policy="learn", learn=True)
    start(m)
    assert not m.learners[0].q.any()
    m.apply(
        ctx(0), None, {**PARAMS, "infl_lo": 0.0, "infl_hi": 0.0}, {}
    )  # the cartel wins: positive rewards
    assert not m.learners[0].q.any()  # nothing is updated until the next state is seen
    m.apply(ctx(1), None, PARAMS, {})
    assert m.learners[0].q.any()


def test_the_imposed_and_honest_baselines_never_defect_or_fight_a_price_war():
    for policy in ("comply", "honest"):
        mech = defect.LearningCartel(5, policy=policy, learn=False)
        r = defect.evaluate(mech, 3)
        assert r["defection_rate"] == 0.0 and r["war_share"] == 0.0


def test_training_is_repeatable_and_refuses_too_many_episodes():
    a, b = defect.train(3, 20, seed=2), defect.train(3, 20, seed=2)
    assert all(np.array_equal(x.q, y.q) for x, y in zip(a.learners, b.learners))
    c = defect.train(3, 20, seed=3)
    assert any(not np.array_equal(x.q, y.q) for x, y in zip(a.learners, c.learners))
    with pytest.raises(ValueError):
        defect.train(3, defect.MAX_EPISODES + 1)


def test_training_and_evaluation_seed_ranges_do_not_overlap():
    assert defect.TRAIN_SEED0 + defect.MAX_EPISODES <= defect.EVAL_SEED0


def test_unknown_policy_and_negative_punishment_are_refused():
    with pytest.raises(ValueError):
        defect.LearningCartel(1, policy="nice")
    with pytest.raises(ValueError):
        defect.LearningCartel(-1)


def test_evaluate_reports_the_defection_war_and_payoff_numbers_and_three_timelines():
    mech = defect.train(3, 30, seed=0)
    r = defect.evaluate(mech, 4, alarm=lambda m: True)
    assert set(r) >= {
        "price",
        "member_payoff",
        "defection_rate",
        "war_share",
        "alarm_rate",
        "timelines",
    }
    assert r["alarm_rate"] == 1.0 and len(r["timelines"]) == 3
    assert all(set(t) <= set("CDP-") and len(t) == 30 for t in r["timelines"])
