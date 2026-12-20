"""The buyer's side (upgrade item 5): which auction rule should the buyer choose?

For one rule the same three kinds of market are played (honest, default cartel, learned cartel). The buyer's
cost is the price paid: the winning bid in each tender divided by the public estimate, averaged over the
tenders of a market. The harm collusion does under that rule is the extra price paid in cartel markets
compared with honest markets under the same rule. The buyer also sees how often our four detectors (trained on
first-price markets, so possibly miscalibrated under other rules) alarm on each kind.

Everything here is pure (numbers in, numbers out); the backend plays the markets.
"""

from __future__ import annotations

import numpy as np

KINDS = ("honest", "default_cartel", "learned_cartel")
BOOT = 2000


def market_price(bids: np.ndarray, estimate: np.ndarray, winners: np.ndarray) -> float:
    """Mean over tenders of (winning bid / public estimate)."""
    bids = np.asarray(bids, dtype=float)
    won = bids[np.arange(len(winners)), np.asarray(winners, dtype=int)]
    return float(np.mean(won / np.asarray(estimate, dtype=float)))


def bootstrap_ratio(
    a: np.ndarray, b: np.ndarray, n: int = BOOT, seed: int = 0
) -> tuple[float, float]:
    """95 % interval of mean(a) / mean(b) - 1 over resamples of the markets (fixed seed, so repeatable)."""
    a, b = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    rng = np.random.default_rng(seed)
    ia = rng.integers(0, len(a), size=(n, len(a)))
    ib = rng.integers(0, len(b), size=(n, len(b)))
    r = a[ia].mean(axis=1) / b[ib].mean(axis=1) - 1
    return float(np.percentile(r, 2.5)), float(np.percentile(r, 97.5))


def summarise(prices: dict[str, list[float]], alarmed: dict[str, list[bool]]) -> dict:
    """Per kind: mean price paid (relative to the estimate), the rate of any-detector alarms, and for the two
    cartel kinds the extra price paid against the honest markets with a bootstrap interval."""
    out: dict = {"kinds": {}}
    honest = np.asarray(prices["honest"], dtype=float)
    for kind in KINDS:
        p = np.asarray(prices[kind], dtype=float)
        a = np.asarray(alarmed[kind], dtype=bool)
        row = {
            "n": len(p),
            "price": float(p.mean()),
            "price_se": float(p.std(ddof=1) / np.sqrt(len(p))) if len(p) > 1 else None,
            "alarm_rate": float(a.mean()),
        }
        if kind != "honest":
            row["overcharge"] = float(p.mean() / honest.mean() - 1)
            row["overcharge_ci"] = bootstrap_ratio(p, honest)
        out["kinds"][kind] = row
    return out
