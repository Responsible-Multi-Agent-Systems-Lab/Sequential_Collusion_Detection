import json
from pathlib import Path

import pytest

from bidrig.collusion import MECHANISMS
from demo.backend import service

TOUR = Path(__file__).resolve().parents[1] / "demo" / "backend" / "tour.json"
OURS = list(service.OURS)

pytestmark = pytest.mark.skipif(not TOUR.exists(), reason="tour.json has not been generated")


def stories():
    return json.loads(TOUR.read_text(encoding="utf-8"))["stories"]


def test_every_story_has_valid_parameters_and_the_fields_the_ui_needs():
    for st in stories():
        assert {"id", "title", "caption", "params", "recorded"} <= set(st)
        p = st["params"]
        service._check(service.SimRequest(**p))  # same validation as the API
        rec = st["recorded"]
        assert set(rec["first_alarm_tender"]) == set(OURS)
        assert set(rec["final"]) == set(OURS)


def test_recorded_outcomes_agree_with_the_recorded_alarms():
    for st in stories():
        rec = st["recorded"]
        collusive = bool(MECHANISMS[st["params"]["mechanism"]].label)
        alarmed = rec["alarmed_ours"]
        assert alarmed == [d for d in OURS if rec["final"][d]["alarm"]]
        if not collusive:
            assert rec["outcome"] == ("quiet" if not alarmed else "false_alarm")
        elif rec["outcome"] == "caught":
            assert alarmed == OURS
        elif rec["outcome"] == "evaded":
            assert alarmed == []


def test_captions_do_not_claim_more_than_was_recorded():
    for st in stories():
        rec, cap = st["recorded"], st["caption"].lower()
        flickers = {d: t for d, t in rec["first_alarm_tender"].items() if t is not None}
        if rec["outcome"] in ("quiet", "evaded"):
            assert "at the end" in cap  # the claim is about the end of the market
            if flickers:
                assert "caveat" in cap and all(f"tender {t}" in cap for t in flickers.values())
        if rec["outcome"] == "caught":
            assert "all raise an alarm" in cap and rec["alarmed_ours"] == OURS
