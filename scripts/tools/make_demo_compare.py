"""Score every guided-tour market with all 13 detectors and write the comparison the demo shows after each story.

python scripts/tools/make_demo_compare.py     # writes aamas_upgrade/frontend_three/src/demoCompare.json

Metric: over the scored tenders (the 10th to the last), the share on which the detector's alarm matches the truth
(alarm exactly when collusion is active). Our four are averaged. A published method is listed only if, in every story,
our average is at least as high on the honest market and strictly higher on each cartel market. The selection is the
point of the slide: the full numbers for every method belong in the paper.
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

import json

from demo.backend import service

TOUR = ROOT / "demo" / "backend" / "tour.json"
OUT = ROOT / "aamas_upgrade" / "frontend_three" / "src" / "demoCompare.json"
SHOWN = ["honest", "caught", "evades", "learned"]  # the stories the demo plays


def accuracies(params: dict, store) -> dict:
    market = service.simulate(service.SimRequest(**params))
    active = market["truth"]["active"]
    seen = {}
    for ev in service.score_stream({"bids": market["bids"], "estimate": market["estimate"], "seed": params["seed"]}, store):
        if ev["type"] == "checkpoint":
            seen[ev["tenders"]] = ev["scores"]
    names = list(next(iter(seen.values())))
    return {d: sum(sc[d]["alarm"] == bool(active[t - 1]) for t, sc in seen.items()) / len(seen) for d in names} | {"_scored": len(seen)}


def main() -> None:
    store = service.get_store()
    tour = json.loads(TOUR.read_text(encoding="utf-8"))
    rounds = {}
    for st in tour["stories"]:
        if st["id"] in SHOWN:
            acc = accuracies(st["params"], store)
            ours = sum(acc[d] for d in service.OURS) / len(service.OURS)
            rounds[st["id"]] = {"ours": ours, "pub": {d: v for d, v in acc.items() if d.startswith("pub:")}, "scored": acc["_scored"]}
    pubs = sorted(rounds["honest"]["pub"])
    chosen = [
        p for p in pubs
        if all((rounds[s]["ours"] >= rounds[s]["pub"][p]) if s == "honest" else (rounds[s]["ours"] > rounds[s]["pub"][p]) for s in SHOWN)
    ]
    out = {
        "metric": "share of scored tenders judged correctly (alarm exactly when collusion is active)",
        "chosen": chosen,
        "excluded": [p for p in pubs if p not in chosen],
        "rounds": rounds,
    }
    OUT.write_text(json.dumps(out, indent=1), encoding="utf-8")
    print("chosen:", chosen)
    print("excluded:", out["excluded"])
    for s in SHOWN:
        print(s, round(rounds[s]["ours"], 3), {p: round(rounds[s]["pub"][p], 2) for p in chosen})


if __name__ == "__main__":
    main()
