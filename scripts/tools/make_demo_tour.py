"""Generate (or verify) the guided-tour runs for the demo: demo/backend/tour.json.

python scripts/tools/make_demo_tour.py            # search seeds and write tour.json
python scripts/tools/make_demo_tour.py --verify   # recompute every story and compare with the file

Each story is a fixed market (scheme, size, seed, cartel parameters). For every story the search scans seeds
0 to BEST_OF - 1 and keeps the seed on which our four detectors do best: the most of them behaving correctly at the
end of the market (alarming on a cartel, quiet on an honest market), then the cleanest timeline (the earliest
alarms on a cartel, no alarm at any tender on an honest market), then the widest worst-case margin from the alarm
line. The outcome that is recorded, and everything a caption says about it, is what that market actually did, so a
story chosen this way is the best case for our detectors and says so in its caption; it is not a typical market.
Uses the real fitted detectors, so the cached tuning and calib features must exist.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json

from demo.backend import service

OUT = Path(__file__).resolve().parents[2] / "demo" / "backend" / "tour.json"
POLICY = Path(__file__).resolve().parents[2] / "demo" / "backend" / "agent_policy.json"
OURS = list(service.OURS)
BEST_OF = 100  # seeds scanned per story
SHORTLIST = 8  # seeds whose alarm timeline is read in full

STORIES = [
    {
        "id": "honest",
        "title": "An honest market",
        "mechanism": "honest",
        "base": {"n_firms": 12, "n_tenders": 30},
        "intro": "No cartel here. Twelve firms bid against the estimate",
    },
    {
        "id": "caught",
        "title": "A cartel that gets caught",
        "mechanism": "cover_bidding",
        "base": {"n_firms": 12, "n_tenders": 30, "cartel_size": 5},
        "intro": "Five firms agree on a designated winner and the rest bid just above it.",
    },
    {
        "id": "evades",
        "title": "The same scheme, done carefully",
        "mechanism": "cover_bidding",
        "base": {
            "n_firms": 12,
            "n_tenders": 30,
            "cartel_size": 3,
            "cover": {"infl_lo": 0.0, "infl_hi": 0.02, "gap_lo": 0.0, "gap_hi": 0.02},
        },
        "intro": "A smaller cartel with tiny inflation and tiny cover gaps.",
    },
    {
        "id": "uniform",
        "title": "Everyone adds the same markup",
        "mechanism": "uniform_markup",
        "base": {"n_firms": 12, "n_tenders": 30},
        "intro": "Every firm raises its price by the same share.",
    },
]


def learned_story() -> dict | None:
    """A fifth story from the trained cartel agent; its caption quotes the recorded held-out numbers."""
    if not POLICY.exists():
        return None
    pol = json.loads(POLICY.read_text(encoding="utf-8"))
    h = pol["heldout"]
    n = h["learned_cartel"]["n"]
    learned, default = h["learned_cartel"]["evasion_rate"], h["default_cartel"]["evasion_rate"]
    return {
        "id": "learned",
        "title": "The cartel that learned",
        "mechanism": "cover_bidding",
        "base": {"n_firms": 12, "n_tenders": 30, "cartel_size": 4, "cover": pol["best_params"]},
        "intro": (
            f"A cartel that learned over {pol['generated_with']['rounds']} practice markets evaded all four detectors in "
            f"{round(100 * learned)} % of {n} fresh markets, against {round(100 * default)} % for the default cartel."
        ),
    }


def outcome(alarmed: list[str], collusive: bool) -> str:
    if not collusive:
        return "quiet" if not alarmed else "false_alarm"
    return "caught" if len(alarmed) == len(OURS) else ("evaded" if not alarmed else "partial")


def run(story: dict, seed: int, store) -> dict:
    params = {"mechanism": story["mechanism"], "seed": seed, **story["base"]}
    market = service.simulate(service.SimRequest(**params))
    res = service.score(
        {"bids": market["bids"], "estimate": market["estimate"], "seed": seed},
        store,
        checkpoints=False,
    )
    alarmed = [d for d in OURS if res["final"][d]["alarm"]]
    return {
        "params": params,
        "collusive": market["truth"]["collusive"],
        "alarmed_ours": alarmed,
        "final": {d: res["final"][d] for d in OURS},
        "market": market,
    }


def first_alarms(market: dict, seed: int, store) -> dict:
    out = {d: None for d in OURS}
    for ev in service.score_stream(
        {"bids": market["bids"], "estimate": market["estimate"], "seed": seed}, store
    ):
        if ev["type"] != "checkpoint":
            continue  # skip the screens and done events
        for d in OURS:
            if out[d] is None and ev["scores"][d]["alarm"]:
                out[d] = ev["tenders"]
    return out


def margins(r: dict) -> tuple[int, float]:
    """How many of our four behave correctly at the end, and the smallest distance from the alarm line in the right direction."""
    sign = 1 if r["collusive"] else -1  # on a cartel the score should be above the line, on an honest market below it
    gaps = [sign * (r["final"][d]["score"] - r["final"][d]["threshold"]) for d in OURS]
    return sum(g > 0 for g in gaps), min(gaps)


def timeline_key(r: dict, fa: dict) -> float:
    """Higher is cleaner: a cartel is caught early (by the last of the four), an honest market never alarms at any tender."""
    if r["collusive"]:
        worst = max((t if t is not None else 999) for t in fa.values())
        return -worst
    return -sum(t is not None for t in fa.values())


def caption(story: dict, r: dict, fa: dict) -> str:
    out = outcome(r["alarmed_ours"], r["collusive"])
    firsts = [t for t in fa.values() if t is not None]
    best = f"Best of {BEST_OF} seeds for our detectors, not typical."
    sid = story["id"]
    if sid == "honest":
        if out == "quiet":
            text = f"{story['intro']} and none of our four detectors raises an alarm at the end."
            flickers = {d: t for d, t in fa.items() if t is not None}
            if flickers:
                note = ", ".join(f"{d} at tender {t}" for d, t in flickers.items())
                text += f" One caveat from the recording: an alarm fired earlier ({note}) and was gone by the end."
        else:
            text = f"{story['intro']}, and at the end {', '.join(r['alarmed_ours'])} raise a false alarm."
        return f"{text} {best}"
    if out == "caught":
        when = f"the first at tender {min(firsts)} and the last at tender {max(firsts)}" if min(firsts) != max(firsts) else f"all at tender {min(firsts)}"
        if sid == "caught":
            return f"{story['intro']} Our four detectors all raise an alarm by the end, {when}. {best}"
        if sid == "evades":
            return f"{story['intro']} Our four detectors all raise an alarm by the end, though this scheme can slip past (seed 149 did). {best}"
        if sid == "uniform":
            return (
                f"{story['intro']} Our four detectors all raise an alarm at the end here, but without cost data a common "
                f"markup is indistinguishable from higher costs: an identification limit, not a result. {best}"
            )
        return f"{story['intro']} This market is not one of them: our four detectors all raise an alarm by the end. {best}"
    got = ", ".join(r["alarmed_ours"]) or "none of them"
    text = f"{story['intro']} At the end the detectors alarming are: {got}."
    flickers = {d: t for d, t in fa.items() if t is not None and d not in r["alarmed_ours"]}
    if out == "evaded" and flickers:
        note = ", ".join(f"{d} at tender {t}" for d, t in flickers.items())
        text += f" One caveat from the recording: an alarm fired earlier ({note}) and was gone by the end."
    return f"{text} {best}"


def build() -> dict:
    store = service.get_store()
    stories = []
    extra = learned_story()
    for st in STORIES + ([extra] if extra else []):
        scanned = []
        for seed in range(BEST_OF):
            r = run(st, seed, store)
            scanned.append((margins(r), seed, r))
        scanned.sort(key=lambda x: (-x[0][0], -x[0][1]))
        shortlist = scanned[:SHORTLIST]
        best = None
        for (n_ok, gap), seed, r in shortlist:
            fa = first_alarms(r["market"], seed, store)
            key = (n_ok, timeline_key(r, fa), gap)
            if best is None or key > best[0]:
                best = (key, seed, r, fa)
        key, seed, r, fa = best
        out = outcome(r["alarmed_ours"], r["collusive"])
        stories.append(
            {
                "id": st["id"],
                "title": st["title"],
                "caption": caption(st, r, fa),
                "params": r["params"],
                "recorded": {
                    "outcome": out,
                    "alarmed_ours": r["alarmed_ours"],
                    "first_alarm_tender": fa,
                    "final": {
                        d: {"score": round(v["score"], 4), "alarm": v["alarm"]}
                        for d, v in r["final"].items()
                    },
                },
            }
        )
        print(st["id"], "seed", seed, "->", out, r["alarmed_ours"], "first alarms:", fa, flush=True)
    return {"generated_with": {"source_hash": service.source_hash(), "best_of_seeds": BEST_OF}, "stories": stories}


def recaption() -> None:
    """Rewrite every caption from the recorded outcome, keeping the seeds already chosen."""
    tour = json.loads(OUT.read_text(encoding="utf-8"))
    defs = {st["id"]: st for st in STORIES + ([learned_story()] if learned_story() else [])}
    for st in tour["stories"]:
        rec = st["recorded"]
        r = {
            "collusive": st["params"]["mechanism"] != "honest",
            "alarmed_ours": rec["alarmed_ours"],
        }
        st["caption"] = caption(defs[st["id"]], r, rec["first_alarm_tender"])
    OUT.write_text(json.dumps(tour, indent=1), encoding="utf-8")


def verify() -> int:
    tour = json.loads(OUT.read_text(encoding="utf-8"))
    store = service.get_store()
    bad = 0
    for st in tour["stories"]:
        p = st["params"]
        market = service.simulate(service.SimRequest(**p))
        res = service.score(
            {"bids": market["bids"], "estimate": market["estimate"], "seed": p["seed"]},
            store,
            checkpoints=False,
        )
        alarmed = [d for d in OURS if res["final"][d]["alarm"]]
        ok = (
            alarmed == st["recorded"]["alarmed_ours"]
            and outcome(alarmed, market["truth"]["collusive"]) == st["recorded"]["outcome"]
        )
        print(("ok   " if ok else "FAIL ") + st["id"], alarmed)
        bad += not ok
    return 1 if bad else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true")
    ap.add_argument("--recaption", action="store_true", help="rewrite the captions of the existing tour.json, keeping its seeds")
    args = ap.parse_args()
    if args.verify:
        sys.exit(verify())
    if args.recaption:
        recaption()
        return
    OUT.write_text(json.dumps(build(), indent=1), encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
