import numpy as np
import pytest

from bidrig.collusion import MECHANISMS
from bidrig.simulator import (
    FLOOR_LIFT,
    MarketSpec,
    apply_floor,
    average_bid_winner,
    sample_config,
    simulate_market,
)


def make(mech="honest", seed=0, **spec):
    rng = np.random.default_rng(seed)
    cfg = sample_config(MarketSpec().with_(**spec), rng)
    return simulate_market(cfg, MECHANISMS[mech], rng)


def test_default_rule_is_first_price_and_lowest_bid_wins():
    for seed in range(5):
        m = make(seed=seed)
        assert m.config.rule == "first_price" and m.config.cost_level == 1.0
        assert np.array_equal(m.winners, np.nanargmin(m.bids, axis=1))


def test_explicit_default_options_leave_the_stream_unchanged():
    a = make(seed=4)
    b = make(seed=4, rule="first_price", cost_level=((1.0, 1.0),))
    assert np.array_equal(a.bids, b.bids, equal_nan=True)


def test_unknown_rule_rejected():
    with pytest.raises(ValueError):
        sample_config(MarketSpec().with_(rule="dutch"), np.random.default_rng(0))


def test_average_bid_winner_is_closest_below_trimmed_mean():
    bids = np.array([1.0, 8.0, 9.0, 10.0, 11.0, 12.0, 13.0, 14.0, 15.0, 40.0])
    # 10 bids: trim one at each end; kept 8..15, mean 11.5; closest at or below is 11.0 (index 4)
    assert average_bid_winner(bids) == 4
    assert average_bid_winner(np.array([np.nan, 5.0, 6.0, np.nan, 7.0])) == 2  # mean 6, no trim


def test_average_bid_market_winner_is_never_lowest_with_many_bidders():
    m = make(
        "honest", seed=2, rule="average_bid", n_firms=((80, 120),), participation=((0.6, 0.9),)
    )
    lowest = np.nanargmin(m.bids, axis=1)
    assert (m.winners != lowest).mean() > 0.9
    for t, w in enumerate(m.winners):
        assert not np.isnan(m.bids[t, w])


def test_price_floor_lifts_low_bids_and_keeps_missing():
    rng = np.random.default_rng(0)
    bids = np.array([50.0, np.nan, 98.0, 105.0])
    out = apply_floor(bids, 100.0, rng)
    assert np.isnan(out[1])
    assert (out[[0, 2]] >= 100.0).all() and (out[[0, 2]] <= 100.0 * (1 + FLOOR_LIFT)).all()
    assert out[3] == 105.0


def test_price_floor_market_respects_floor_and_is_deterministic():
    kw = {"rule": "price_floor", "floor_ratio": ((0.95, 0.95),), "cost_level": ((0.7, 0.8),)}
    a, b = make("rotation", seed=7, **kw), make("rotation", seed=7, **kw)
    assert np.array_equal(a.bids, b.bids, equal_nan=True)
    floor = a.config.floor_ratio * a.estimate
    seen = ~np.isnan(a.bids)
    assert (a.bids[seen] >= np.broadcast_to(floor[:, None], a.bids.shape)[seen] - 1e-9).all()
    assert 0.7 <= a.config.cost_level <= 0.8


@pytest.mark.parametrize("mech", list(MECHANISMS))
def test_every_mechanism_runs_under_the_new_rules(mech):
    for kw in ({"rule": "average_bid"}, {"rule": "price_floor"}):
        m = make(mech, seed=1, **kw)
        # bid_suppression withdraws bids by design, with any rule, so only one bidder is required
        assert ((~np.isnan(m.bids)).sum(axis=1) >= 1).all()
        assert m.winners.shape == (m.config.n_tenders,)


def test_rule_splits_exist_and_use_their_rules():
    from bidrig.datasets import generate_market, split_sets

    for name, rule in (("italy", "average_bid"), ("japan", "price_floor")):
        for role in ("tuning", "calib", "validation"):
            sets = split_sets(f"{role}_{name}", scale=0.1)
            assert sets and all(s.spec.rule == rule for s in sets)
        m = generate_market(0, f"tuning_{name}", split_sets(f"tuning_{name}", 0.1)[0], 0)
        assert m.config.rule == rule
    assert not any("honest@in" in s.name for s in split_sets("tuning_italy", 0.1))
