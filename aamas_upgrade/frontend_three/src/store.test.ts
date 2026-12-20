import { describe, expect, it } from "vitest";

import { caughtByOurs, currentRun, ghostRun, initialState, instrumentState, MAX_PINNED, reducer, scoresAt, type State } from "./store";
import { makeMarket, makeScores } from "./test/fixtures";
import type { Run } from "./types";

const PARAMS = { mechanism: "cover_bidding", n_firms: 8, n_tenders: 25, cost_spread: null, seed: 1, cartel_size: null, cover: null };

function run(id: number, n = 25): Run {
  return { id, params: PARAMS, market: makeMarket({ collusive: true, n }), screens: null, scores: {}, ms: {}, done: false, error: null };
}
const started = (s: State, id: number) => reducer(s, { type: "runStarted", run: run(id) });

describe("store", () => {
  it("starting a run makes it current, resets the playhead and starts playing", () => {
    const s = started({ ...initialState, playhead: 9, pinnedFirm: 3 }, 1);
    expect(currentRun(s)?.id).toBe(1);
    expect(s).toMatchObject({ playhead: 0, playing: true, pinnedFirm: null });
  });

  it("keeps the newest six runs but never drops a pinned one", () => {
    let s = initialState;
    for (let i = 1; i <= 3; i++) s = started(s, i);
    s = reducer(s, { type: "pinRun", id: 1 });
    for (let i = 4; i <= 9; i++) s = started(s, i);
    expect(s.runs.map((r) => r.id)).toEqual([9, 8, 7, 6, 5, 4, 1]);
  });

  it("allows at most three pinned runs and toggles", () => {
    let s = initialState;
    for (let i = 1; i <= 5; i++) s = reducer(started(s, i), { type: "pinRun", id: i });
    expect(s.pinnedRuns).toHaveLength(MAX_PINNED);
    expect(s.pinnedRuns).toEqual([3, 4, 5]);
    expect(reducer(s, { type: "pinRun", id: 4 }).pinnedRuns).toEqual([3, 5]);
  });

  it("collects screens, scores and timings for the right run only", () => {
    let s = started(started(initialState, 1), 2);
    s = reducer(s, { type: "checkpoint", runId: 1, tenders: 10, scores: makeScores(["full_signal_boosting"]), ms: 210 });
    s = reducer(s, { type: "screens", runId: 1, screens: { screens: { cv: [0.1] }, cv_rank: [1] } });
    expect(s.runs.find((r) => r.id === 1)?.scores[10].full_signal_boosting.alarm).toBe(true);
    expect(s.runs.find((r) => r.id === 1)?.ms[10]).toBe(210);
    expect(s.runs.find((r) => r.id === 1)?.screens?.cv_rank).toEqual([1]);
    expect(s.runs.find((r) => r.id === 2)?.scores).toEqual({});
  });

  it("advances the playhead and stops at the end", () => {
    let s = started(initialState, 1);
    s = { ...s, playhead: 24 };
    s = reducer(s, { type: "tenderCompleted" });
    expect(s).toMatchObject({ playhead: 25, playing: false });
    expect(reducer(s, { type: "tenderCompleted" }).playhead).toBe(25);
  });

  it("scrubbing clamps and pauses; play at the end restarts", () => {
    let s = started(initialState, 1);
    expect(reducer(s, { type: "setPlayhead", value: 99 })).toMatchObject({ playhead: 25, playing: false });
    expect(reducer(s, { type: "setPlayhead", value: -4 }).playhead).toBe(0);
    s = { ...s, playhead: 25, playing: false };
    expect(reducer(s, { type: "play" })).toMatchObject({ playhead: 0, playing: true });
  });

  it("pins and unpins a firm, and toggles the lens", () => {
    let s = reducer(initialState, { type: "pinFirm", firm: 2 });
    expect(s.pinnedFirm).toBe(2);
    expect(reducer(s, { type: "pinFirm", firm: 2 }).pinnedFirm).toBeNull();
    s = reducer(s, { type: "toggleLens" });
    expect(s.lens).toBe(true);
  });

  it("remembers which regulator the lens shows, starting with full_signal_boosting", () => {
    expect(initialState.regulator).toBe("full_signal_boosting");
    const s = reducer(initialState, { type: "setRegulator", name: "pub:benford" });
    expect(s.regulator).toBe("pub:benford");
    expect(reducer(s, { type: "toggleLens" }).regulator).toBe("pub:benford");
  });

  it("the ghost is the newest pinned run, else the previous run", () => {
    let s = started(started(started(initialState, 1), 2), 3);
    expect(ghostRun(s)?.id).toBe(2);
    s = reducer(s, { type: "pinRun", id: 1 });
    expect(ghostRun(s)?.id).toBe(1);
    expect(ghostRun(started(initialState, 1))).toBeNull();
  });
});

describe("scores and instruments", () => {
  const r = { ...run(1), scores: { 10: makeScores([]), 15: makeScores(["full_signal_boosting"]) }, ms: { 10: 100, 15: 120 } };
  it("finds the latest scores at or before t", () => {
    expect(scoresAt(r, 14).at).toBe(10);
    expect(scoresAt(r, 15).at).toBe(15);
    expect(scoresAt(r, 9)).toEqual({ scores: null, at: 0 });
  });
  it("is warming up before the tenth tender, reading until a score arrives, then scored", () => {
    expect(instrumentState(r, 6)).toEqual({ kind: "warming", seen: 6 });
    expect(instrumentState(r, 12)).toEqual({ kind: "reading", lastAt: 10 });
    expect(instrumentState(r, 15)).toEqual({ kind: "scored", at: 15, ms: 120 });
  });
  it("counts how many of our four were alarming at the end", () => {
    expect(caughtByOurs(r)).toBeNull();
    const done = { ...r, scores: { ...r.scores, 25: makeScores(["full_signal_boosting", "single_null_boosting", "pub:benford"]) } };
    expect(caughtByOurs(done)).toBe(2); // published methods do not count
  });
});
