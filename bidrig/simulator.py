"""Market simulator: repeated first-price procurement tenders with persistent bidders.

A market is a fixed set of firms that meet in ``T`` sequential tenders. Each firm has a
persistent cost efficiency, type-specific specialisation offsets and a capacity backlog
that raises its cost after recent wins (an honest source of rotation-like patterns).
The buyer publishes a noisy engineering estimate per tender, built from the project size
only, never from realised costs. Honest firms bid cost times a uniform market markup
(0-25 % by default) plus small firm-specific markups and competition shading.

Auction rules (``MarketSpec.rule``): ``first_price`` (default; the lowest bid wins), ``average_bid``
(Italy-style: the winner is the bid closest below the mean of the bids left after trimming the top
and bottom 10 %) and ``price_floor`` (Japan-style: bids below a floor set as a share of the
estimate are lifted to just above it). With the default rule and cost level, the random stream and
every generated market are identical to the version without these options.

All randomness comes from the ``rng`` argument; nothing uses the global ``random`` module.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace

import numpy as np

Intervals = tuple[tuple[float, float], ...]

MIN_BIDDERS = 3
RULES = ("first_price", "average_bid", "price_floor")
TRIM_SHARE = 0.10  # share of bids cut at each end before the average-bid mean
FLOOR_LIFT = 0.02  # firms bid at the floor times (1 + U(0, FLOOR_LIFT))


def draw_from(intervals: Intervals, rng: np.random.Generator, integer: bool = False) -> float:
    """Draw uniformly from a union of closed intervals, weighting intervals by length.

    Integer draws treat ``(a, b)`` as the inclusive set ``{a, ..., b}``.
    """
    if integer:
        widths = np.array([b - a + 1 for a, b in intervals], dtype=float)
    else:
        widths = np.array([b - a for a, b in intervals], dtype=float)
        if widths.sum() == 0:
            widths = np.ones(len(intervals))
    idx = int(rng.choice(len(intervals), p=widths / widths.sum()))
    a, b = intervals[idx]
    if integer:
        return int(rng.integers(int(a), int(b) + 1))
    return float(rng.uniform(a, b))


@dataclass(frozen=True)
class MarketSpec:
    """Ranges (unions of intervals) from which a market's parameters are drawn."""

    n_firms: Intervals = ((10, 22),)
    n_tenders: Intervals = ((20, 60),)
    cost_spread: Intervals = ((0.06, 0.18),)  # sd of log persistent efficiency
    idio_sd: Intervals = ((0.03, 0.10),)  # sd of per-tender log cost noise
    estimate_noise: Intervals = ((0.05, 0.20),)  # sd of log engineering-estimate error
    markup: Intervals = ((0.0, 0.25),)  # uniform honest markup
    capacity: Intervals = ((0.0, 0.15),)  # cost increase per unit of backlog
    participation: Intervals = ((0.4, 0.9),)
    specialization: Intervals = ((0.0, 0.15),)  # sd of firm x tender-type cost offsets
    rule: str = "first_price"  # one of RULES
    floor_ratio: Intervals = ((0.9, 0.95),)  # price_floor only: floor / estimate
    cost_level: Intervals = ((1.0, 1.0),)  # multiplier on all costs; (1, 1) draws nothing

    def with_(self, **kwargs) -> "MarketSpec":
        return replace(self, **kwargs)


@dataclass(frozen=True)
class MarketConfig:
    n_firms: int
    n_tenders: int
    cost_spread: float
    idio_sd: float
    estimate_noise: float
    markup: float
    capacity: float
    participation: float
    specialization: float
    n_types: int
    type_participation_bias: float
    backlog_decay: float
    shading: float
    bid_noise: float
    rule: str = "first_price"
    floor_ratio: float = 0.0
    cost_level: float = 1.0


def sample_config(spec: MarketSpec, rng: np.random.Generator) -> MarketConfig:
    if spec.rule not in RULES:
        raise ValueError(f"unknown auction rule {spec.rule!r}")
    cfg = MarketConfig(
        n_firms=int(draw_from(spec.n_firms, rng, integer=True)),
        n_tenders=int(draw_from(spec.n_tenders, rng, integer=True)),
        cost_spread=draw_from(spec.cost_spread, rng),
        idio_sd=draw_from(spec.idio_sd, rng),
        estimate_noise=draw_from(spec.estimate_noise, rng),
        markup=draw_from(spec.markup, rng),
        capacity=draw_from(spec.capacity, rng),
        participation=draw_from(spec.participation, rng),
        specialization=draw_from(spec.specialization, rng),
        n_types=int(rng.integers(1, 4)),
        type_participation_bias=float(rng.uniform(0.0, 1.0)),
        backlog_decay=float(rng.uniform(0.5, 0.9)),
        shading=float(rng.uniform(0.0, 0.10)),
        bid_noise=float(rng.uniform(0.0, 0.02)),
    )
    # New options draw after every original draw, and only when switched on.
    extra: dict = {"rule": spec.rule}
    if spec.rule == "price_floor":
        extra["floor_ratio"] = draw_from(spec.floor_ratio, rng)
    if spec.cost_level != MarketSpec.cost_level:
        extra["cost_level"] = draw_from(spec.cost_level, rng)
    return replace(cfg, **extra)


@dataclass
class Market:
    """One simulated market. ``bids`` is (T, N) with NaN where a firm did not bid."""

    bids: np.ndarray
    estimate: np.ndarray
    label: int
    mechanism: str
    members: tuple[int, ...]
    active: np.ndarray  # (T,) bool: cartel behaviour applied in this tender
    config: MarketConfig
    params: dict = field(default_factory=dict)
    winners: np.ndarray | None = None  # (T,) index of the awarded firm under the market's rule


@dataclass
class TenderContext:
    """What a collusion mechanism may see and change in one tender."""

    t: int
    n_tenders: int
    estimate: float
    cost: np.ndarray  # (N,) realised costs (private)
    honest: np.ndarray  # (N,) honest bids
    part: np.ndarray  # (N,) bool participation
    bids: np.ndarray  # (N,) current bids, NaN for non-participants
    rng: np.random.Generator


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-x))


def average_bid_winner(bids: np.ndarray) -> int:
    """Italy-style award: the bid closest below the mean of the trimmed bids."""
    firms = np.flatnonzero(~np.isnan(bids))
    order = firms[np.argsort(bids[firms], kind="stable")]
    cut = int(np.ceil(TRIM_SHARE * len(order))) if len(order) >= 5 else 0
    kept = order[cut : len(order) - cut]
    mean = float(bids[kept].mean())
    below = kept[bids[kept] <= mean]
    return int(below[np.argmax(bids[below])])


def apply_floor(bids: np.ndarray, floor: float, rng: np.random.Generator) -> np.ndarray:
    """Japan-style: bids under the floor are lifted to just above it."""
    lifted = floor * (1.0 + rng.uniform(0.0, FLOOR_LIFT, len(bids)))
    with np.errstate(invalid="ignore"):
        return np.where(bids < lifted, lifted, bids)


def simulate_market(
    cfg: MarketConfig, mechanism, rng: np.random.Generator, params: dict | None = None
) -> Market:
    """Simulate one market. ``mechanism`` is a ``collusion.Mechanism`` (``HONEST`` for none)."""
    n, n_t = cfg.n_firms, cfg.n_tenders
    eff = np.exp(rng.normal(0.0, cfg.cost_spread, n))
    offsets = (
        rng.normal(0.0, cfg.specialization, (n, cfg.n_types))
        if cfg.specialization > 0
        else (np.zeros((n, cfg.n_types)))
    )
    p_mean = np.clip(cfg.participation + rng.uniform(-0.15, 0.15, n), 0.05, 0.98)
    firm_markup = cfg.markup + rng.uniform(0.0, 0.03, n)
    size = 100.0 * np.exp(rng.normal(0.0, 0.5, n_t))
    types = rng.integers(0, cfg.n_types, n_t)
    estimate = size * np.exp(rng.normal(0.0, cfg.estimate_noise, n_t))

    if params is None:
        params = mechanism.sample_params(cfg, rng)
    state = mechanism.init_state(cfg, params, rng)

    bids_all = np.full((n_t, n), np.nan)
    active = np.zeros(n_t, dtype=bool)
    backlog = np.zeros(n)
    winners = np.zeros(n_t, dtype=int)
    spec_scale = cfg.specialization if cfg.specialization > 0 else 1.0
    for t in range(n_t):
        z = offsets[:, types[t]] / spec_scale
        p = _sigmoid(np.log(p_mean / (1 - p_mean)) - cfg.type_participation_bias * z)
        part = rng.random(n) < p
        if part.sum() < MIN_BIDDERS:
            outside = np.flatnonzero(~part)
            extra = rng.choice(outside, size=MIN_BIDDERS - int(part.sum()), replace=False)
            part[np.sort(extra)] = True
        cost = (
            size[t]
            * eff
            * np.exp(offsets[:, types[t]] + rng.normal(0.0, cfg.idio_sd, n))
            * (1.0 + cfg.capacity * backlog)
            * cfg.cost_level
        )
        noise = np.exp(rng.normal(0.0, cfg.bid_noise, n))
        honest = cost * (1.0 + firm_markup + cfg.shading / part.sum()) * noise
        bids = np.where(part, honest, np.nan)
        ctx = TenderContext(t, n_t, float(estimate[t]), cost, honest, part.copy(), bids, rng)
        bids, active[t] = mechanism.apply(ctx, cfg, params, state)
        if cfg.rule == "price_floor":
            bids = apply_floor(bids, cfg.floor_ratio * float(estimate[t]), rng)
        bids_all[t] = bids
        winner = average_bid_winner(bids) if cfg.rule == "average_bid" else int(np.nanargmin(bids))
        winners[t] = winner
        backlog *= cfg.backlog_decay
        backlog[winner] += 1.0

    return Market(
        bids=bids_all,
        estimate=estimate,
        label=int(mechanism.label),
        mechanism=mechanism.name,
        members=tuple(int(m) for m in params.get("members", ())),
        active=active,
        config=cfg,
        params=params,
        winners=winners,
    )
