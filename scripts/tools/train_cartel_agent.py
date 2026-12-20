"""Train the adaptive cartel agent against the real detectors and write demo/backend/agent_policy.json.

python scripts/tools/train_cartel_agent.py            # learn, evaluate on held-out markets, write the file
python scripts/tools/train_cartel_agent.py --verify   # re-evaluate the recorded settings on the held-out markets

Training markets use seeds 1000 and up, held-out markets 5000 and up, so the evaluation never reuses a
market the agent trained on. The regulator is the frozen set of our four detectors (5 % false-alarm
thresholds, fitted on the simulated tuning split); the agent learns against it and it does not adapt
back. See demo/backend/agent.py for the reward, which is a stated proxy for overcharge.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import argparse
import json

from demo.backend import agent, service

OUT = Path(__file__).resolve().parents[2] / "demo" / "backend" / "agent_policy.json"
ROUNDS = 500
TRAIN_SEED = 1000
HELD_OUT = range(5000, 5060)


def make_evade(store):
    def evade(params: dict) -> bool:
        market = service.simulate(service.SimRequest(**params))
        res = service.score(
            {"bids": market["bids"], "estimate": market["estimate"], "seed": params["seed"]},
            store,
            checkpoints=False,
        )
        return not any(res["final"][d]["alarm"] for d in service.OURS)

    return evade


def build() -> dict:
    store = service.get_store()
    evade = make_evade(store)
    result = agent.learn(evade, ROUNDS, TRAIN_SEED)
    best = agent.all_arms()[result["best"]]
    held = {
        "seeds": [HELD_OUT.start, HELD_OUT.stop - 1],
        "default_cartel": agent.evaluate(evade, agent.default_params, HELD_OUT),
        "learned_cartel": agent.evaluate(evade, best.params, HELD_OUT),
    }
    return {
        "generated_with": {
            "source_hash": service.source_hash(),
            "rounds": ROUNDS,
            "train_seed_start": TRAIN_SEED,
        },
        "definition": {
            "regulator": "our four detectors, frozen, 5 % false-alarm thresholds",
            "evaded": "none of our four detectors alarms at the end of the market",
            "reward": "overcharge (mean winner inflation) if evaded, else 0; a proxy, not a profit",
            "cartel": {
                "scheme": "cover_bidding",
                "firms": agent.N_FIRMS,
                "tenders": agent.N_TENDERS,
                "size": agent.CARTEL_SIZE,
            },
        },
        **result,
        "best_params": best.params(0)["cover"],
        "heldout": held,
    }


def verify() -> int:
    pol = json.loads(OUT.read_text(encoding="utf-8"))
    evade = make_evade(service.get_store())
    best = agent.all_arms()[pol["best"]]
    bad = 0
    for name, make in (("default_cartel", agent.default_params), ("learned_cartel", best.params)):
        now = agent.evaluate(evade, make, HELD_OUT)
        rec = pol["heldout"][name]
        ok = abs(now["evasion_rate"] - rec["evasion_rate"]) < 1e-9
        print(
            ("ok   " if ok else "FAIL ") + name,
            f"evasion {now['evasion_rate']:.3f} (recorded {rec['evasion_rate']:.3f})",
        )
        bad += not ok
    return 1 if bad else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify", action="store_true")
    args = ap.parse_args()
    if args.verify:
        sys.exit(verify())
    pol = build()
    OUT.write_text(json.dumps(pol, indent=1), encoding="utf-8")
    h = pol["heldout"]
    best = pol["arms"][pol["best"]]
    print(
        "best arm: inflation",
        best["inflation"],
        "gap",
        best["gap"],
        "evasion",
        best["evasion_rate"],
    )
    for k in ("default_cartel", "learned_cartel"):
        print(k, {x: round(h[k][x], 3) for x in ("evasion_rate", "mean_overcharge")})
    print("wrote", OUT)


if __name__ == "__main__":
    main()
