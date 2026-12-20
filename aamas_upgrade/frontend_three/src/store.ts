import { MIN_SCORED_TENDERS } from "./choreography";
import type { Run, Scores, TenderScreens } from "./types";

export type DrawerState = null | { kind: "cartel" } | { kind: "detectors" } | { kind: "evidence" } | { kind: "detector"; name: string };

export interface State {
  runs: Run[]; // newest first
  currentId: number | null;
  playhead: number; // tenders completed in the current run
  playing: boolean;
  speed: number;
  lens: boolean;
  regulator: string; // the detector the lens judges
  pinnedFirm: number | null;
  pinnedRuns: number[]; // run ids, at most three
  drawer: DrawerState;
  tourIndex: number | null;
}

export const MAX_RUNS = 6;
export const MAX_PINNED = 3;
export const SPEEDS = [0.5, 1, 2, 4];

export const initialState: State = {
  runs: [],
  currentId: null,
  playhead: 0,
  playing: false,
  speed: 1,
  lens: false,
  regulator: "full_signal_boosting",
  pinnedFirm: null,
  pinnedRuns: [],
  drawer: null,
  tourIndex: null,
};

export type Action =
  | { type: "runStarted"; run: Run }
  | { type: "screens"; runId: number; screens: TenderScreens }
  | { type: "checkpoint"; runId: number; tenders: number; scores: Scores; ms: number }
  | { type: "streamDone"; runId: number }
  | { type: "streamError"; runId: number; detail: string }
  | { type: "tenderCompleted" }
  | { type: "setPlayhead"; value: number }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSpeed"; value: number }
  | { type: "toggleLens" }
  | { type: "setRegulator"; name: string }
  | { type: "pinFirm"; firm: number | null }
  | { type: "pinRun"; id: number }
  | { type: "drawer"; drawer: DrawerState }
  | { type: "tour"; index: number | null };

const patchRun = (s: State, id: number, f: (r: Run) => Run): State => ({
  ...s,
  runs: s.runs.map((r) => (r.id === id ? f(r) : r)),
});

export function currentRun(s: State): Run | null {
  return s.runs.find((r) => r.id === s.currentId) ?? null;
}

/** The run drawn as a ghost: the newest pinned run, else the run before the current one. */
export function ghostRun(s: State): Run | null {
  const cur = currentRun(s);
  if (!cur) return null;
  const pinned = s.pinnedRuns.map((id) => s.runs.find((r) => r.id === id)).find((r) => r && r.id !== cur.id);
  if (pinned) return pinned;
  const i = s.runs.findIndex((r) => r.id === cur.id);
  return s.runs[i + 1] ?? null;
}

export function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "runStarted": {
      const keep = new Set(s.pinnedRuns);
      const runs = [a.run, ...s.runs].filter((r, i) => i < MAX_RUNS || keep.has(r.id));
      return { ...s, runs, currentId: a.run.id, playhead: 0, playing: true, pinnedFirm: null };
    }
    case "screens":
      return patchRun(s, a.runId, (r) => ({ ...r, screens: { screens: a.screens.screens, cv_rank: a.screens.cv_rank } }));
    case "checkpoint":
      return patchRun(s, a.runId, (r) => ({
        ...r,
        scores: { ...r.scores, [a.tenders]: a.scores },
        ms: { ...r.ms, [a.tenders]: a.ms },
      }));
    case "streamDone":
      return patchRun(s, a.runId, (r) => ({ ...r, done: true }));
    case "streamError":
      return patchRun(s, a.runId, (r) => ({ ...r, error: a.detail, done: true }));
    case "tenderCompleted": {
      const run = currentRun(s);
      if (!run) return s;
      const playhead = Math.min(s.playhead + 1, run.market.n_tenders);
      return { ...s, playhead, playing: playhead < run.market.n_tenders ? s.playing : false };
    }
    case "setPlayhead": {
      const run = currentRun(s);
      const max = run ? run.market.n_tenders : 0;
      return { ...s, playhead: Math.min(Math.max(Math.round(a.value), 0), max), playing: false };
    }
    case "play": {
      const run = currentRun(s);
      if (!run) return s;
      const restart = s.playhead >= run.market.n_tenders;
      return { ...s, playing: true, playhead: restart ? 0 : s.playhead };
    }
    case "pause":
      return { ...s, playing: false };
    case "setSpeed":
      return { ...s, speed: a.value };
    case "toggleLens":
      return { ...s, lens: !s.lens };
    case "setRegulator":
      return { ...s, regulator: a.name };
    case "pinFirm":
      return { ...s, pinnedFirm: s.pinnedFirm === a.firm ? null : a.firm };
    case "pinRun": {
      if (s.pinnedRuns.includes(a.id)) return { ...s, pinnedRuns: s.pinnedRuns.filter((x) => x !== a.id) };
      const next = [...s.pinnedRuns, a.id];
      return { ...s, pinnedRuns: next.slice(-MAX_PINNED) };
    }
    case "drawer":
      return { ...s, drawer: a.drawer };
    case "tour":
      return { ...s, tourIndex: a.index };
  }
}

/** The latest scores at or before `t` tenders seen, with the tender count they belong to. */
export function scoresAt(run: Run, t: number): { scores: Scores | null; at: number } {
  let best = 0;
  for (const k of Object.keys(run.scores)) {
    const n = Number(k);
    if (n <= t && n > best) best = n;
  }
  return best ? { scores: run.scores[best], at: best } : { scores: null, at: 0 };
}

/** What an instrument should show after `t` tenders: warming up, reading (score not here yet) or a score. */
export type InstrumentState =
  | { kind: "warming"; seen: number }
  | { kind: "reading"; lastAt: number }
  | { kind: "scored"; at: number; ms: number | null };

export function instrumentState(run: Run, t: number): InstrumentState {
  if (t < MIN_SCORED_TENDERS) return { kind: "warming", seen: t };
  if (run.scores[t]) return { kind: "scored", at: t, ms: run.ms[t] ?? null };
  if (run.error) return { kind: "reading", lastAt: scoresAt(run, t).at };
  return { kind: "reading", lastAt: scoresAt(run, t).at };
}

export const OURS_NAMES = ["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting"];

/** How many of our four detectors were alarming at the end of the market (null until scored). */
export function caughtByOurs(run: Run): number | null {
  const final = run.scores[run.market.n_tenders];
  if (!final) return null;
  return OURS_NAMES.filter((d) => final[d]?.alarm).length;
}
