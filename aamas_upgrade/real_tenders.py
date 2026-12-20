"""Real tenders (Italy, Brazil, Japan) for the demo's "Real tenders" menu.

Source: the supplementary data of Garcia Rodriguez, Rodriguez-Montequin, Ballesteros-Perez, Love and Signor (2022),
Automation in Construction 133, 104047 (see docs/paper/licence_and_data.md: the article is reported CC BY-NC-ND
4.0 by repositories; the licence of the supplementary file itself is not verified). The CSV files are read from
data/real/ in the repository (git-ignored: never committed, never published; the environment variable BIDRIG_REAL_DATA
points elsewhere). Firm identifiers are the ones in the file.

A "window" is 30 consecutive tenders (stride 5, as in bidrig.realwin). Our detectors score the whole window. The stage
can only draw a few dozen rows, so the display market keeps the 20 firms that bid most often in the window and adds one
lane, "others", holding the lowest bid among the rest (and the winner when the winner is not one of the 20).
"""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path

import numpy as np

from bidrig.realdata import DATASETS, load
from bidrig.realeval import tender_matrix

COUNTRIES = ("italy", "brazil", "japan")
WINDOW = 30
STRIDE = 5
SHOWN_FIRMS = 20
TITLES = {
    "italy": "Italy (Turin road works)",
    "brazil": "Brazil (Petrobras)",
    "japan": "Japan (Okinawa)",
}
FORMAT_TEXT = {
    "average_bid": "average-bid auction: the winner is never the lowest bid",
    "first_price": "first price: the lowest bid always wins",
    "first_price_floor": "first price with a floor: the lowest bid wins most tenders",
}


def data_dir() -> Path:
    env = os.environ.get("BIDRIG_REAL_DATA")
    return Path(env) if env else Path(__file__).resolve().parents[1] / "data" / "real"


def available() -> bool:
    d = data_dir()
    return all((d / DATASETS[c]["file"]).exists() for c in COUNTRIES)


@lru_cache(maxsize=None)
def _country(name: str):
    """(standardised table, bids matrix, estimates, tender labels, tender ids, firm ids, winner column per tender)."""
    if name not in COUNTRIES:
        raise ValueError(f"unknown country {name!r}")
    df = load(name, data_dir())
    bids, est, lab, tid, firms = tender_matrix(df)
    col = {f: j for j, f in enumerate(firms)}
    orders = np.sort(df["order"].unique())
    row = {o: i for i, o in enumerate(orders)}
    winner = np.full(len(orders), -1, dtype=int)
    for o, f in zip(df.loc[df["winner"] == 1, "order"], df.loc[df["winner"] == 1, "firm"]):
        winner[row[o]] = col[f]
    member = np.zeros(len(firms), dtype=bool)
    member_rows = df[df["member"] == 1]
    member_by_tender = {}
    for o, f in zip(member_rows["order"], member_rows["firm"]):
        member_by_tender.setdefault(row[o], set()).add(col[f])
    return {
        "df": df,
        "bids": bids,
        "est": est,
        "lab": lab,
        "tid": tid,
        "firms": firms,
        "winner": winner,
        "member_by_tender": member_by_tender,
        "member": member,
    }


def starts(n_tenders: int) -> list[int]:
    return list(range(0, n_tenders - WINDOW + 1, STRIDE))


def summary() -> dict:
    """What is in the files, per country, and the share of labelled-collusive tenders in each window."""
    out = {}
    for c in COUNTRIES:
        d = _country(c)
        s = starts(d["bids"].shape[0])
        out[c] = {
            "title": TITLES[c],
            "format": FORMAT_TEXT[DATASETS[c]["format"]],
            "tenders": int(d["bids"].shape[0]),
            "bids": int(np.isfinite(d["bids"]).sum()),
            "firms": int(len(d["firms"])),
            "collusive_tender_share": float(d["lab"].mean()),
            "window": WINDOW,
            "stride": STRIDE,
            "window_starts": s,
            "window_collusive_share": [float(d["lab"][a : a + WINDOW].mean()) for a in s],
        }
    return out


def display_columns(bids: np.ndarray, k: int = SHOWN_FIRMS) -> tuple[list[int], list[int]]:
    """(the k firm columns with the most bids, the rest), each in column order of the window."""
    counts = np.isfinite(bids).sum(axis=0)
    order = np.argsort(-counts, kind="stable")
    shown = sorted(int(j) for j in order[:k])
    rest = sorted(int(j) for j in order[k:])
    return shown, rest


def window_market(country: str, start: int) -> dict:
    """The window as {market (for the stage), scoring (all firms, for the detectors), info}."""
    d = _country(country)
    n = d["bids"].shape[0]
    if start < 0 or start + WINDOW > n or (start % STRIDE) != 0:
        raise ValueError(f"start must be a multiple of {STRIDE} between 0 and {n - WINDOW}")
    sl = slice(start, start + WINDOW)
    raw = d["bids"][sl]
    keep = np.flatnonzero(
        np.isfinite(raw).any(axis=0)
    )  # firms that bid at least once in the window
    bids = raw[:, keep]
    est = d["est"][sl]
    firm_ids = d["firms"][keep]
    shown, rest = display_columns(bids)
    disp = bids[:, shown]
    labels = [f"#{int(firm_ids[j])}" for j in shown]
    n_bids = [int(np.isfinite(bids[t]).sum()) for t in range(WINDOW)]
    winners_full = d["winner"][sl]
    col_in_window = {int(k): j for j, k in enumerate(keep)}
    winners = []
    if rest:
        others = np.full(WINDOW, np.nan)
        with np.errstate(all="ignore"):
            others = np.where(
                np.isfinite(bids[:, rest]).any(axis=1),
                np.nanmin(np.where(np.isfinite(bids[:, rest]), bids[:, rest], np.inf), axis=1),
                np.nan,
            )
        disp = np.column_stack([disp, others])
        labels.append(f"others ({len(rest)})")
    other_lane = len(shown)
    for t in range(WINDOW):
        w = int(winners_full[t])
        j = col_in_window.get(w, -1)
        if j < 0 or not np.isfinite(bids[t, j]):  # no winner flag in the file: the lowest bid
            j = int(np.nanargmin(bids[t]))
        winners.append(shown.index(j) if j in shown else other_lane)
    members = set()
    for t in range(WINDOW):
        for f in d["member_by_tender"].get(start + t, ()):
            j = col_in_window.get(int(f), -1)
            if j in shown:
                members.add(shown.index(j))
    lab = d["lab"][sl]
    market = {
        "mechanism": f"real_{country}",
        "seed": start,
        "n_firms": int(disp.shape[1]),
        "n_tenders": WINDOW,
        "bids": [[None if not np.isfinite(x) else float(x) for x in row] for row in disp],
        "estimate": [float(x) for x in est],
        "winners": winners,
        "labels": labels,
        "n_bids": n_bids,
        "truth": {
            "collusive": bool(lab.mean() >= 0.5),
            "members": sorted(members),
            "active": [bool(x) for x in lab],
            "parameters": {},
        },
    }
    scoring = {
        "bids": [[None if not np.isfinite(x) else float(x) for x in row] for row in bids],
        "estimate": [float(x) for x in est],
        "seed": int(start),
    }
    info = {
        "country": country,
        "start": int(start),
        "firms_in_window": int(len(keep)),
        "firms_shown": len(shown),
        "tender_ids": [int(x) for x in d["tid"][sl]],
        "labelled_collusive_tenders": int(lab.sum()),
    }
    return {"market": market, "scoring": scoring, "info": info}


# ---- scoring a window: prefixes in parallel worker processes, finished windows cached on disk ----

import json  # noqa: E402
import time  # noqa: E402
from concurrent.futures import ProcessPoolExecutor  # noqa: E402

from bidrig.detectors.names import from_record  # noqa: E402

CACHE_DIR = Path(__file__).resolve().parent / "cache_real"  # derived scores only; gitignored
_POOL: ProcessPoolExecutor | None = None


def _init_worker() -> None:
    from demo.backend import service

    service.get_store()


def score_prefix(args):
    """(t, scores, ms) for the first t tenders of a window; runs in a worker process."""
    bids, est, seed, t = args
    from demo.backend import service

    t0 = time.perf_counter()
    scores = service._prefix_scores(service.get_store(), bids, est, seed, t)
    return t, scores, round(1000 * (time.perf_counter() - t0), 1)


def _pool() -> ProcessPoolExecutor:
    global _POOL
    if _POOL is None:
        _POOL = ProcessPoolExecutor(
            max_workers=max(2, min(12, (os.cpu_count() or 4) - 2)), initializer=_init_worker
        )
    return _POOL


def cache_path(country: str, start: int) -> Path:
    return CACHE_DIR / f"{country}_{start}.json"


def stream_window(
    country: str, start: int, bids: np.ndarray, est: np.ndarray, screens: dict, min_t: int
):
    """Yield the same events as demo.backend.service.score_stream for a real window. A finished window is cached,
    so replaying it is instant; the first play scores the prefixes in parallel."""
    path = cache_path(country, start)
    if path.exists():
        yield from from_record(json.loads(path.read_text(encoding="utf-8")))
        return
    n_t = bids.shape[0]
    events = [{"type": "screens", **screens}]
    yield events[0]
    jobs = [(bids, est, int(start), t) for t in range(min_t, n_t + 1)]
    for t, scores, ms in _pool().map(score_prefix, jobs):
        ev = {"type": "checkpoint", "tenders": t, "scores": scores, "ms": ms}
        events.append(ev)
        yield ev
    done = {"type": "done", "tenders": n_t}
    events.append(done)
    CACHE_DIR.mkdir(exist_ok=True)
    path.write_text(json.dumps(events), encoding="utf-8")
    yield done
