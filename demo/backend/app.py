"""FastAPI app for the demo. Start from the repo root:

    uvicorn demo.backend.app:app --port 8000

Routes: GET /api/health, /api/meta, /api/scoreboard; POST /api/simulate, /api/score. The first
call that needs the detectors loads (or fits and caches) them; set DEMO_SHOW_REAL=1 to include the
real-tender scoreboard once the dataset licence has been checked (it is off by default).
"""

import json
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from bidrig import scoreboard
from demo.backend import service

ROOT = Path(__file__).resolve().parents[2]
DIST = Path(
    os.environ.get("DEMO_DIST", ROOT / "aamas_upgrade" / "frontend_three" / "dist")
)  # DEMO_DIST: serve another build

app = FastAPI(title="Bid-rigging detection demo", version="0.1")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class SimulateBody(BaseModel):
    mechanism: str = "rotation"
    n_firms: int = Field(12, ge=6, le=30)
    n_tenders: int = Field(30, ge=20, le=60)
    cost_spread: float | None = Field(None, ge=0.02, le=0.30)
    seed: int = Field(0, ge=0, le=2**31 - 1)
    cartel_size: int | None = Field(None, ge=2, le=30)
    cover: dict[str, float] | None = None


class ScoreBody(BaseModel):
    bids: list[list[float | None]]
    estimate: list[float]
    seed: int = Field(0, ge=0, le=2**31 - 1)
    checkpoints: bool = True


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/meta")
def meta():
    return {
        "mechanisms": service.mechanism_catalog(),
        "limits": service.LIMITS,
        "cover_parameters": list(service.COVER_PARAMS),
        "detectors": [
            {"name": d, "ours": d in service.OURS, "credited": d.startswith("pub:")}
            for d in service.DESIGNS
        ],
        "real_scoreboard_enabled": os.environ.get("DEMO_SHOW_REAL") == "1",
    }


@app.post("/api/simulate")
def simulate(body: SimulateBody):
    try:
        return service.simulate(service.SimRequest(**body.model_dump()))
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@app.post("/api/score")
def score(body: ScoreBody):
    try:
        return service.score(body.model_dump(), checkpoints=body.checkpoints)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@app.post("/api/score/stream")
def score_stream(body: ScoreBody):
    """Server-sent events: one ``checkpoint`` event per tender from the 10th, then ``done``."""
    try:
        events = service.score_stream(body.model_dump())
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


@app.get("/api/tour")
def tour():
    """The guided-tour runs (see scripts/tools/make_demo_tour.py); 404 if not generated."""
    path = Path(__file__).resolve().parent / "tour.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="tour.json has not been generated")
    return json.loads(path.read_text(encoding="utf-8"))


@app.get("/api/agent")
def agent_policy():
    """What the adaptive cartel agent learned (see scripts/tools/train_cartel_agent.py); 404 if not trained."""
    path = Path(__file__).resolve().parent / "agent_policy.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="agent_policy.json has not been generated")
    return json.loads(path.read_text(encoding="utf-8"))


@app.get("/api/scoreboard")
def get_scoreboard():
    """Headline numbers read from the logged results; the real-tender table is opt-in."""
    out = {"simulated_macro_auc": scoreboard.sim_macro(), "real": None}
    if os.environ.get("DEMO_SHOW_REAL") == "1":
        out["real"] = {
            f"{method}|{country}": v for (method, country), v in scoreboard.real_values().items()
        }
    return out


if DIST.exists():  # the built React app, served by the same process
    app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/")
    def index():
        return FileResponse(DIST / "index.html")
