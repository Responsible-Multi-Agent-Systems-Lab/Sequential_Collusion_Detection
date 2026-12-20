"""IMP-4: compare label-free statistics of simulated honest markets with the real tenders.

python scripts/retraining/calibrate_rule_specs.py

No collusion label is read. The statistics per tender are: bidders, median bid / estimate, the
coefficient of variation of bids, the share of bids within 0.5 % of the lowest, and (Italy) the
winner's rank among the bids. Used to fix the ITALY and JAPAN specs in bidrig/datasets.py before
any detector is trained.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import sys
from pathlib import Path

import numpy as np

from bidrig.collusion import HONEST  # noqa: E402
from bidrig.datasets import ITALY, JAPAN  # noqa: E402
from bidrig.realdata import load, make_windows  # noqa: E402
from bidrig.simulator import sample_config, simulate_market  # noqa: E402


def tender_stats(bids: np.ndarray, est: np.ndarray, winner=None) -> dict:
    n = (~np.isnan(bids)).sum(axis=1)
    r = bids / est[:, None]
    med = np.nanmedian(r, axis=1)
    cv = np.nanstd(r, axis=1) / np.nanmean(r, axis=1)
    bind = np.nanmean(r <= np.nanmin(r, axis=1)[:, None] * 1.005, axis=1)
    out = {"bidders": n, "ratio": med, "cv": cv, "bind": bind}
    if winner is not None:
        rank = np.array(
            [(np.nansum(bids[t] < bids[t, w]) + 1) / n[t] for t, w in enumerate(winner)]
        )
        out["winner_rank"] = rank
    return out


def summarise(stats: dict) -> str:
    q = lambda v: np.round(np.nanquantile(v, [0.1, 0.5, 0.9]), 3)  # noqa: E731
    return "  ".join(f"{k} {q(v)}" for k, v in stats.items())


def real_stats(name: str) -> dict:
    df = load(name)
    stats = {}
    for w in make_windows(df, name, 30):
        s = tender_stats(w.bids, w.estimate)
        for k, v in s.items():
            stats.setdefault(k, []).append(v)
    out = {k: np.concatenate(v) for k, v in stats.items()}
    wins = make_windows(df, name, 30)
    out["firms_per_window"] = np.array([len(w.firms) for w in wins], dtype=float)
    return out


def sim_stats(spec, n=80) -> dict:
    stats, firms = {}, []
    for i in range(n):
        rng = np.random.default_rng([4, i])
        cfg = sample_config(spec, rng)
        m = simulate_market(cfg, HONEST, rng)
        s = tender_stats(m.bids, m.estimate, m.winners)
        firms.append(cfg.n_firms)
        for k, v in s.items():
            stats.setdefault(k, []).append(v)
    out = {k: np.concatenate(v) for k, v in stats.items()}
    out["firms"] = np.array(firms, dtype=float)
    return out


if __name__ == "__main__":
    for name, spec in (("italy", ITALY), ("japan", JAPAN)):
        print(name.upper(), spec)
        print(" real", summarise(real_stats(name)))
        print(" sim ", summarise(sim_stats(spec)))
