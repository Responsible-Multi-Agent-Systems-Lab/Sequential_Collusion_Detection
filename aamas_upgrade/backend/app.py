"""The upgrade app: every route of the demo backend, plus the arms-race results.

    uvicorn aamas_upgrade.backend.app:app --port 8000     # from the repo root

It reuses demo.backend.app (same routes, same detectors) and serves aamas_upgrade/frontend_three/dist once it is built
(`cd aamas_upgrade/frontend_three && npm install && npm run build`).
"""

import json
import os
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
# The built frontend. A DEMO_DIST set by the caller wins.
os.environ.setdefault("DEMO_DIST", str(HERE.parent / "frontend_three" / "dist"))  # before the demo app is imported

from fastapi import HTTPException  # noqa: E402

from bidrig.detectors.names import from_record  # noqa: E402
from demo.backend.app import app  # noqa: E402

RESULTS = HERE.parent / "results"


@app.get("/api/armsrace")
def arms_race():
    """The recorded arms race between the learning cartel and the retraining regulator."""
    path = RESULTS / "arms_race.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="arms_race.json has not been generated")
    return from_record(json.loads(path.read_text(encoding="utf-8")))


# ---- "Beat the agent": the visitor sets a cartel's two knobs and is scored on fresh markets ----

from pydantic import BaseModel, Field  # noqa: E402

from demo.backend import agent as agent_mod  # noqa: E402
from demo.backend import service  # noqa: E402

CHALLENGE_SEED0 = 8000  # fixed fresh markets, so every visitor faces the same ones
CHALLENGE_MARKETS = 6


class ChallengeBody(BaseModel):
    inflation: float = Field(
        ..., ge=0.0, le=0.5, description="largest inflation of the designated winner"
    )
    gap: float = Field(
        ..., ge=0.0, le=0.5, description="largest gap of the cover bids above the winner"
    )


def run_challenge(
    inflation: float, gap: float, markets: int = CHALLENGE_MARKETS, seed0: int = CHALLENGE_SEED0
) -> dict:
    """Play the visitor's cartel on `markets` fresh markets against our four detectors."""
    store = service.get_store()
    arm = agent_mod.Arm(inflation, gap)
    results = []
    for k in range(markets):
        params = arm.params(seed0 + k)
        market = service.simulate(service.SimRequest(**params))
        res = service.score(
            {"bids": market["bids"], "estimate": market["estimate"], "seed": params["seed"]},
            store,
            checkpoints=False,
        )
        alarmed = [d for d in service.OURS if res["final"][d]["alarm"]]
        results.append({"seed": params["seed"], "evaded": not alarmed, "alarmed": alarmed})
    evaded = sum(r["evaded"] for r in results)
    return {
        "inflation": inflation,
        "gap": gap,
        "markets": markets,
        "evaded": evaded,
        "evasion_rate": evaded / markets,
        "overcharge_if_undetected": arm.overcharge,
        "score": arm.overcharge * evaded / markets,
        "results": results,
    }


@app.post("/api/challenge")
def challenge(body: ChallengeBody):
    out = run_challenge(body.inflation, body.gap)
    policy = RESULTS.parent.parent / "demo" / "backend" / "agent_policy.json"
    if policy.exists():
        held = json.loads(policy.read_text(encoding="utf-8"))["heldout"]
        out["reference"] = {
            "default_cartel": {
                "evasion_rate": held["default_cartel"]["evasion_rate"],
                "score": held["default_cartel"]["mean_overcharge"],
            },
            "learned_cartel": {
                "evasion_rate": held["learned_cartel"]["evasion_rate"],
                "score": held["learned_cartel"]["mean_overcharge"],
            },
            "n": held["learned_cartel"]["n"],
        }
    return out


# ---- "Why did it alarm?": occlusion explanations of each of our four detectors ----

from aamas_upgrade import explain as explain_mod  # noqa: E402
from bidrig.datasets import load_table  # noqa: E402
from demo.backend.app import ScoreBody  # noqa: E402

_REFERENCE = None


def honest_reference():
    """Median of every feature over the honest calibration markets (seed 0), cached."""
    global _REFERENCE
    if _REFERENCE is None:
        _REFERENCE = explain_mod.honest_reference(load_table(0, "calib").X)
    return _REFERENCE


def run_explain(payload: dict) -> dict:
    store = service.get_store()
    bids, est, seed = service.parse_market(payload)
    rng = np.random.default_rng([seed, service.DEMO_STREAM, 1])
    row = service._features_row(bids, est, rng)
    ref = honest_reference()
    detectors = {}
    for d in service.OURS:
        e = explain_mod.explain_detector(store.models[d], row, ref)
        e["threshold"] = store.thresholds[d]
        e["alarm"] = e["score"] > e["threshold"]
        detectors[d] = e
    return {"detectors": detectors, "reference_markets": "honest calibration markets, seed 0"}


@app.post("/api/explain")
def explain(body: ScoreBody):
    try:
        return run_explain(body.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


# ---- "Be the regulator": the visitor sets the false-alarm level and how many detectors must agree ----

from aamas_upgrade import regulate as regulate_mod  # noqa: E402

REG_SEED0 = {"honest": 9000, "default_cartel": 9100, "learned_cartel": 9200}
REG_MARKETS = 20  # per kind
_REG_DATA = None


def calib_rows():
    return load_table(0, "calib").X


def _learned_cover() -> dict:
    policy = RESULTS.parent.parent / "demo" / "backend" / "agent_policy.json"
    return json.loads(policy.read_text(encoding="utf-8"))["best_params"]


def regulation_data() -> dict:
    """Scores of our four detectors on fixed honest, default-cartel and learned-cartel markets, and on the honest
    calibration markets. Built once (the markets are simulated and scored on the first request)."""
    global _REG_DATA
    if _REG_DATA is not None:
        return _REG_DATA
    store = service.get_store()
    rows, kinds = [], []
    for kind, seed0 in REG_SEED0.items():
        for i in range(REG_MARKETS):
            seed = seed0 + i
            if kind == "honest":
                params = {
                    "mechanism": "honest",
                    "n_firms": agent_mod.N_FIRMS,
                    "n_tenders": agent_mod.N_TENDERS,
                    "seed": seed,
                }
            elif kind == "default_cartel":
                params = agent_mod.default_params(seed)
            else:
                params = {**agent_mod.default_params(seed), "cover": _learned_cover()}
            market = service.simulate(service.SimRequest(**params))
            res = service.score(
                {"bids": market["bids"], "estimate": market["estimate"], "seed": seed},
                store,
                checkpoints=False,
            )["final"]
            rows.append([res[d]["score"] for d in service.OURS])
            kinds.append(kind)
    calib = calib_rows()
    calib_scores = np.column_stack([store.models[d].score(calib) for d in service.OURS])
    _REG_DATA = {"scores": np.array(rows), "kinds": kinds, "calib": calib_scores}
    return _REG_DATA


class RegulateBody(BaseModel):
    far: float = Field(..., gt=0.0, le=0.3, description="false-alarm level of each detector")
    k: int = Field(..., ge=1, le=4, description="detectors that must alarm before acting")


@app.post("/api/regulate")
def regulate(body: RegulateBody):
    d = regulation_data()
    out = regulate_mod.play(d["scores"], d["kinds"], d["calib"], body.far, body.k)
    out["preset"] = regulate_mod.play(
        d["scores"], d["kinds"], d["calib"], regulate_mod.PRESET["far"], regulate_mod.PRESET["k"]
    )
    out["curve"] = regulate_mod.curve(d["scores"], d["kinds"], d["calib"])
    out["detectors"] = list(service.OURS)
    return out


# ---- The buyer's side: what price does each auction rule give, with and without a cartel? ----

from aamas_upgrade import buyer as buyer_mod  # noqa: E402
from bidrig.simulator import RULES  # noqa: E402

BUYER_SEED0 = {"honest": 9300, "default_cartel": 9400, "learned_cartel": 9500}
BUYER_MARKETS = 20  # per kind and rule
RULE_TEXT = {
    "first_price": "The lowest bid wins and is paid what it bid.",
    "average_bid": "Italian-style: bids far from the average are dropped and the winner is picked near the average, so lowballing does not win.",
    "price_floor": "Japanese-style: bids below a floor (90 to 95% of the estimate) are lifted to just above it.",
}
_BUYER_CACHE: dict = {}


def buyer_params(kind: str, seed: int, rule: str) -> dict:
    if kind == "honest":
        base = {
            "mechanism": "honest",
            "n_firms": agent_mod.N_FIRMS,
            "n_tenders": agent_mod.N_TENDERS,
            "seed": seed,
        }
    elif kind == "default_cartel":
        base = agent_mod.default_params(seed)
    else:
        base = {**agent_mod.default_params(seed), "cover": _learned_cover()}
    return {**base, "rule": rule}


def run_buyer(rule: str) -> dict:
    """Play the buyer's rule on fixed honest, default-cartel and learned-cartel markets (cached per rule)."""
    if rule not in RULES:
        raise ValueError(f"unknown auction rule {rule!r}")
    if rule in _BUYER_CACHE:
        return _BUYER_CACHE[rule]
    store = service.get_store()
    prices, alarmed = {}, {}
    for kind, seed0 in BUYER_SEED0.items():
        prices[kind], alarmed[kind] = [], []
        for i in range(BUYER_MARKETS):
            m = service.simulate(service.SimRequest(**buyer_params(kind, seed0 + i, rule)))
            bids = np.array([[np.nan if x is None else x for x in row] for row in m["bids"]])
            prices[kind].append(buyer_mod.market_price(bids, m["estimate"], m["winners"]))
            res = service.score(
                {"bids": m["bids"], "estimate": m["estimate"], "seed": seed0 + i},
                store,
                checkpoints=False,
            )["final"]
            alarmed[kind].append(any(res[d]["alarm"] for d in service.OURS))
    out = {"rule": rule, "text": RULE_TEXT[rule], **buyer_mod.summarise(prices, alarmed)}
    _BUYER_CACHE[rule] = out
    return out


class BuyerBody(BaseModel):
    rule: str


@app.post("/api/buyer")
def buyer(body: BuyerBody):
    try:
        return run_buyer(body.rule)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


# ---- Cartel members as learning agents who can defect (recorded study) ----


def defection_path() -> Path:
    return RESULTS / "defection.json"


@app.get("/api/defection")
def defection():
    """The recorded study of learning cartel members who can defect (aamas_upgrade/run_defection.py)."""
    path = defection_path()
    if not path.exists():
        raise HTTPException(status_code=404, detail="defection.json has not been generated")
    return json.loads(path.read_text(encoding="utf-8"))


# ---- Real tenders (Italy, Brazil, Japan): windows played on the desk, and the logged real-data results ----

import time  # noqa: E402

import numpy as np  # noqa: E402,F811
from fastapi.responses import StreamingResponse  # noqa: E402

from aamas_upgrade import real_tenders  # noqa: E402
from bidrig import scoreboard as scoreboard_mod  # noqa: E402


@app.get("/api/real/summary")
def real_summary():
    """What the files contain, the labelled-collusive share of every window, and the logged tender-level AUCs."""
    if not real_tenders.available():
        return {"available": False, "data_dir": str(real_tenders.data_dir())}
    try:
        scores = {f"{m}|{c}": v for (m, c), v in scoreboard_mod.real_values().items()}
    except Exception:  # logged results missing: the windows can still be played
        scores = {}
    return {
        "available": True,
        "countries": real_tenders.summary(),
        "scores": scores,
        "source": "Garcia Rodriguez, Rodriguez-Montequin, Ballesteros-Perez, Love and Signor (2022), Automation in Construction 133, 104047",
    }


@app.get("/api/real/window")
def real_window(country: str, start: int):
    if not real_tenders.available():
        raise HTTPException(status_code=404, detail="the real-tender files were not found")
    try:
        return real_tenders.window_market(country, start)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


def real_events(payload: dict, store=None):
    """Like service.score_stream, for a real window: many more firms than the demo's limits allow."""
    bids = np.array([[np.nan if x is None else float(x) for x in row] for row in payload["bids"]])
    est = np.array(payload["estimate"], dtype=float)
    if bids.ndim != 2 or bids.shape[0] != len(est) or not (20 <= bids.shape[0] <= 60):
        raise ValueError("bids must be 20 to 60 tenders by firms and match the estimate length")
    if np.any(bids[~np.isnan(bids)] <= 0) or np.any(est <= 0):
        raise ValueError("bids and estimates must be positive")
    country = str(payload.get("country", "")).lower()
    if country not in real_tenders.COUNTRIES:
        raise ValueError("country must be italy, brazil or japan")
    seed = int(payload.get("seed", 0))
    return real_tenders.stream_window(
        country, seed, bids, est, service.per_tender_screens(bids), service.MIN_CHECKPOINT
    )


class RealStreamBody(ScoreBody):
    country: str


@app.post("/api/real/stream")
def real_stream(body: RealStreamBody):
    try:
        events = real_events(body.model_dump())
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    def sse():
        try:
            for ev in events:
                yield "data: " + json.dumps(ev) + "\n\n"
        except Exception as e:  # keep the stream well formed for the client
            yield "data: " + json.dumps({"type": "error", "detail": str(e)}) + "\n\n"

    return StreamingResponse(
        sse(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
    )


# ---- the page icon (the demo app only serves /assets and the index page) ----

from fastapi.responses import FileResponse  # noqa: E402


@app.get("/favicon.svg", include_in_schema=False)
def favicon():
    path = Path(os.environ.get("DEMO_DIST", "")) / "favicon.svg"
    if not path.is_file():
        raise HTTPException(status_code=404, detail="no favicon in this build")
    return FileResponse(path, media_type="image/svg+xml")


# ---- Live learning: watch the cartel members learn to comply or defect ----

import threading  # noqa: E402
from typing import Literal  # noqa: E402

from aamas_upgrade import defect as defect_mod  # noqa: E402
from aamas_upgrade.run_defection import make_alarm  # noqa: E402

LIVE_WINDOW = 10  # episodes averaged into one progress event
LIVE_SECONDS = 120  # a run that has not finished after this long no longer blocks the next visitor
_LIVE = {"until": 0.0}
_LIVE_LOCK = threading.Lock()


class LiveDefectionBody(BaseModel):
    punish: int = Field(
        ..., ge=0, le=30, description="tenders of price war after a defection (0 = none)"
    )
    size: Literal[4, 12] = Field(4, description="cartel members (of 12 firms)")
    episodes: int = Field(300, ge=50, le=600)
    seed: int = Field(0, ge=0, le=1000)
    alarm: bool = Field(True, description="also score the test markets with our four detectors")


def live_take(seconds: float = LIVE_SECONDS) -> bool:
    """One live run at a time: they use a lot of CPU. A run that never finished stops blocking after ``seconds``."""
    with _LIVE_LOCK:
        if time.time() < _LIVE["until"]:
            return False
        _LIVE["until"] = time.time() + seconds
        return True


def live_release() -> None:
    with _LIVE_LOCK:
        _LIVE["until"] = 0.0


def recorded_reference(size: int, punish: int) -> dict | None:
    """The recorded study's range for the same setting, so a live run can be set beside it."""
    path = defection_path()
    if not path.exists():
        return None
    runs = [
        r
        for r in json.loads(path.read_text(encoding="utf-8"))["runs"]
        if r["size"] == size and r["punish"] == punish
    ]
    if not runs:
        return None
    out = {"n_runs": len(runs)}
    for key in ("defection_rate", "war_share", "price", "alarm_rate"):
        v = [r[key] for r in runs if key in r]
        out[key] = {"mean": float(np.mean(v)), "min": float(min(v)), "max": float(max(v))}
    return out


def live_defection_events(body: LiveDefectionBody, store=None):
    """Train the learning members on fresh markets, yielding a progress event every LIVE_WINDOW episodes, then
    test the frozen cartel on other fresh markets and yield the result."""
    yield {"type": "start", "episodes": body.episodes, "punish": body.punish, "size": body.size}
    window = {"defection": [], "war": [], "price": [], "payoff": []}
    mech = None
    for e, mech, market, log in defect_mod.train_steps(
        body.punish, body.episodes, seed=body.seed, size=body.size
    ):
        window["defection"].append(log.defections / log.decisions if log.decisions else 0.0)
        window["war"].append(log.tenders.count("P") / len(log.tenders))
        window["price"].append(defect_mod.market_price(market))
        window["payoff"].append(float(log.reward.sum() / (len(log.tenders) * mech.size)))
        if (e + 1) % LIVE_WINDOW == 0 or e + 1 == body.episodes:
            yield {
                "type": "progress",
                "episode": e + 1,
                "epsilon": round(mech.eps, 4),
                "defection_rate": float(np.mean(window["defection"])),
                "war_share": float(np.mean(window["war"])),
                "price": float(np.mean(window["price"])),
                "member_payoff": float(np.mean(window["payoff"])),
                "q": defect_mod.q_summary(mech),
            }
            window = {k: [] for k in window}
    yield {"type": "evaluating"}
    alarm = make_alarm(store or service.get_store()) if body.alarm else None
    result = defect_mod.evaluate(mech, 12 if body.alarm else 20, alarm)
    yield {
        "type": "result",
        **result,
        "q": defect_mod.q_summary(mech),
        "recorded": recorded_reference(body.size, body.punish),
    }
    yield {"type": "done"}


@app.post("/api/defection/live")
def defection_live(body: LiveDefectionBody):
    if not live_take():
        raise HTTPException(
            status_code=429, detail="another live run is in progress; try again in a moment"
        )

    def sse():
        try:
            for ev in live_defection_events(body):
                yield "data: " + json.dumps(ev) + "\n\n"
        except Exception as e:  # keep the stream well formed for the client
            yield "data: " + json.dumps({"type": "error", "detail": str(e)}) + "\n\n"
        finally:
            live_release()

    return StreamingResponse(
        sse(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
    )


# ---- Live arms race: a learning cartel against a regulator that retrains, run for the visitor ----

import copy  # noqa: E402

from aamas_upgrade import live_race  # noqa: E402
from aamas_upgrade.real import RealRegulator  # noqa: E402

RACE_SECONDS = 300  # the slot of a live race that never finishes frees itself after this long
_RACE_BASE: dict = {}


class LiveRaceBody(BaseModel):
    rounds: int = Field(4, ge=1, le=live_race.MAX_ROUNDS)
    tries: int = Field(
        96,
        ge=live_race.MIN_TRIES,
        le=live_race.MAX_TRIES,
        description="cartel tries per round, a multiple of 12",
    )
    heldout: int = Field(24, ge=live_race.MIN_HELDOUT, le=live_race.MAX_HELDOUT)
    seed: int = Field(0, ge=0, le=9)


def race_regulator() -> RealRegulator:
    """A fresh regulator for one live race: the original four detectors, fitted once (about 12 s) and copied per race."""
    if "reg" not in _RACE_BASE:
        reg = RealRegulator.from_tables(0)
        reg.freeze_rl_selection = True
        _RACE_BASE["reg"] = reg
    return copy.deepcopy(_RACE_BASE["reg"])


def recorded_race_reference() -> dict | None:
    """The recorded 5x5 repeats (aamas_upgrade/results/arms_race_repeats.json), to set beside a live race."""
    path = RESULTS / "arms_race_repeats.json"
    if not path.exists():
        return None
    g = json.loads(path.read_text(encoding="utf-8"))["grids"].get("small")
    if not g:
        return None
    sp = g["spread"]
    return {
        "n_runs": g["n_runs"],
        "evasion_vs_original": sp["evasion_vs_original"]["mean"],
        "evasion_after_last_update": sp["evasion_after_last_update"]["mean"],
        "default_after_last": sp["default_after_last"]["mean"],
        "honest_quiet_last": sp["honest_quiet_last"]["mean"],
    }


def live_race_events(cfg: live_race.LiveConfig, regulator=None, rows_fn=None):
    for ev in live_race.run_live(
        rows_fn or live_race.parallel_rows, regulator or race_regulator(), cfg
    ):
        if ev["type"] == "start":
            ev = {**ev, "recorded": recorded_race_reference()}
        yield ev


@app.post("/api/armsrace/live")
def armsrace_live(body: LiveRaceBody):
    cfg = live_race.LiveConfig(
        rounds=body.rounds, tries=body.tries, heldout=body.heldout, seed=body.seed
    )
    try:
        live_race.validate(cfg)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    if not live_take(RACE_SECONDS):
        raise HTTPException(
            status_code=429, detail="another live run is in progress; try again in a moment"
        )

    def sse():
        try:
            for ev in live_race_events(cfg):
                yield "data: " + json.dumps(ev) + "\n\n"
        except Exception as e:  # keep the stream well formed for the client
            yield "data: " + json.dumps({"type": "error", "detail": str(e)}) + "\n\n"
        finally:
            live_release()

    return StreamingResponse(
        sse(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"}
    )
