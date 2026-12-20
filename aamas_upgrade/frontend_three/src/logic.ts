import type { TenderVerdict } from "./metrics";
import type { ArmsRaceResult, Run, Scores, SimParams } from "./types";

export const OURS = ["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting"];

const TITLES: Record<string, string> = {
  full_signal_boosting: "Full-Signal Boosting",
  single_null_boosting: "Single-Null Boosting",
  logistic_dependence: "Logistic Dependence",
  bandit_selected_boosting: "Bandit-Selected Boosting",
};

/** The name a viewer reads: the formal title of one of our detectors, or a published method's name without its prefix. */
export function detectorTitle(name: string): string {
  return TITLES[name] ?? name.replace("pub:", "");
}

export type BandKind = Exclude<TenderVerdict, "none">;

/** Runs of consecutive tenders with the same verdict up to tender t, as x-ranges on the half-integer grid. */
export function verdictBands(verdicts: TenderVerdict[], t: number): { from: number; to: number; kind: BandKind }[] {
  const bands: { from: number; to: number; kind: BandKind }[] = [];
  verdicts.forEach((v, i) => {
    if (v === "none" || i >= t) return;
    const last = bands[bands.length - 1];
    if (last && last.kind === v && last.to === i + 0.5) last.to = i + 1.5;
    else bands.push({ from: i + 0.5, to: i + 1.5, kind: v });
  });
  return bands;
}

/** The lens legend: what the red marks mean in this run, and how many of the tenders played carry one. */
export function lensLegend(run: Run, playhead: number): string {
  const real = run.params.mechanism.startsWith("real_");
  const active = run.market.truth.active;
  if (!active.some(Boolean)) return real ? "no tender in this window is labelled collusive" : "no collusion in this market";
  const what = real ? "labelled collusive in the source" : "collusion active";
  if (playhead <= 0) return what;
  return `${what}: ${active.slice(0, playhead).filter(Boolean).length} of ${playhead} tenders played`;
}

export type BannerState = "evaded" | "caught" | "honest_quiet" | "false_alarm";

export function bannerState(collusive: boolean, caughtOurs: number): BannerState {
  if (collusive) return caughtOurs === 0 ? "evaded" : "caught";
  return caughtOurs === 0 ? "honest_quiet" : "false_alarm";
}

export interface TapeLine {
  tender: number;
  kind: "tender" | "alarm" | "clear";
  text: string;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** The tape for tenders 1..upTo: one line per tender, plus a line when one of our detectors changes its mind. */
export function tapeLines(run: Run, upTo: number): TapeLine[] {
  const m = run.market;
  const lines: TapeLine[] = [];
  let prev: Scores | null = null;
  for (let i = 0; i < Math.min(upTo, m.n_tenders); i++) {
    const row = m.bids[i];
    const present = row.map((b, j) => ({ j, r: b === null ? null : b / m.estimate[i] })).filter((x) => x.r !== null) as { j: number; r: number }[];
    const low = present.reduce((a, b) => (b.r < a.r ? b : a), present[0]);
    const fl = (j: number) => m.labels?.[j] ?? `F${j + 1}`;
    const w = m.winners[i];
    lines.push({
      tender: i + 1,
      kind: "tender",
      text: `T${pad(i + 1)}  estimate ${m.estimate[i].toFixed(1)}  ${m.n_bids?.[i] ?? present.length} bids  low ${low ? fl(low.j) : "-"} ${low ? low.r.toFixed(3) : ""}  winner ${fl(w)}`,
    });
    const sc = run.scores[i + 1];
    if (sc) {
      for (const d of OURS) {
        const now = sc[d]?.alarm;
        const before = prev?.[d]?.alarm ?? false;
        if (now && !before) lines.push({ tender: i + 1, kind: "alarm", text: `      ALARM  ${detectorTitle(d)}  ${sc[d].score.toFixed(3)} over ${sc[d].threshold.toFixed(3)}` });
        if (!now && before) lines.push({ tender: i + 1, kind: "clear", text: `      clear  ${detectorTitle(d)}  ${sc[d].score.toFixed(3)} under ${sc[d].threshold.toFixed(3)}` });
      }
      prev = sc;
    }
  }
  return lines;
}

/** First tender at which any of our four detectors alarmed (null if none). */
export function firstAlarm(run: Run): number | null {
  const ts = Object.keys(run.scores).map(Number).sort((a, b) => a - b);
  for (const t of ts) if (OURS.some((d) => run.scores[t][d]?.alarm)) return t;
  return null;
}

/** Fill the optional simulation parameters a server file may leave out (a tour story, for example) with null. */
export function withDefaults(p: Partial<SimParams> & Pick<SimParams, "mechanism" | "n_firms" | "n_tenders" | "seed">): SimParams {
  return { cost_spread: null, cartel_size: null, cover: null, ...p };
}

/** Mean of the last `window` values at each position (shorter at the start). */
export function runningMean(values: number[], window: number): number[] {
  const out: number[] = [];
  let sum = 0;
  values.forEach((v, i) => {
    sum += v;
    if (i >= window) sum -= values[i - window];
    out.push(sum / Math.min(i + 1, window));
  });
  return out;
}

/** The market the agent scene runs on the desk: a cover-bidding cartel of the policy's size and shape. */
export function cartelRun(policy: { definition: { cartel: { firms: number; tenders: number; size: number } } }, cover: Record<string, number>, seed: number): SimParams {
  const c = policy.definition.cartel;
  return { mechanism: "cover_bidding", n_firms: c.firms, n_tenders: c.tenders, cost_spread: null, seed, cartel_size: c.size, cover };
}

/** Wilson interval for a share p out of n (how uncertain a held-out rate is). */
export function wilson(p: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

const pc = (x: number) => `${Math.round(100 * x)}%`;

/** Plain sentences read off the recorded numbers. They state numbers and changes only. */
export function armsRaceReading(res: ArmsRaceResult): string[] {
  const r = res.rounds;
  if (r.length === 0) return ["No rounds were recorded."];
  const first = r[0];
  const last = r[r.length - 1];
  const out: string[] = [];
  out.push(
    `Round 1: the cartel found a setting that evaded ${pc(first.vs_regulator_before_update.learned_cartel_evasion)} of fresh markets; after the regulator retrained on that round's markets the same setting evaded ${pc(first.vs_regulator_after_update.learned_cartel_evasion)}.`,
  );
  if (r.length > 1) {
    out.push(
      `Round ${last.round}: the cartel evaded ${pc(last.vs_regulator_before_update.learned_cartel_evasion)} against the regulator it trained against (round 1: ${pc(first.vs_regulator_before_update.learned_cartel_evasion)}), and ${pc(last.vs_regulator_after_update.learned_cartel_evasion)} after the update.`,
    );
  }
  out.push(
    `The default cartel evaded ${pc(first.vs_regulator_after_update.default_cartel_evasion)} of fresh markets after round 1 and ${pc(last.vs_regulator_after_update.default_cartel_evasion)} after round ${last.round}.`,
  );
  const honest = r.map((x) => x.vs_regulator_after_update.honest_no_alarm);
  const start = first.vs_regulator_before_update.honest_no_alarm;
  out.push(
    `Honest markets with no alarm: ${pc(start)} before any retraining, between ${pc(Math.min(...honest))} and ${pc(Math.max(...honest))} afterwards. ${Math.min(...honest) < start - 0.1 ? "The regulator became noticeably more likely to alarm on honest markets, so part of any gain is more false alarms." : "No large change in false alarms."}`,
  );
  return out;
}

const BACKEND_DOWN = /internal server error|failed to fetch|networkerror|bad gateway|econnrefused|load failed|service unavailable/i;

/** Plain words for the errors a visitor most often meets (the backend is not running), original message kept. */
export function friendlyError(msg: string): string {
  if (!BACKEND_DOWN.test(msg)) return msg;
  return `The backend is not answering or returned an error (${msg}). Make sure it is running: from the project folder, python -m uvicorn aamas_upgrade.backend.app:app --port 8000 (or run aamas_upgrade/start.ps1), then press Retry.`;
}
