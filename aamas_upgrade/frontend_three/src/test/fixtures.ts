import type { AgentPolicy, ArmsRaceResult, DefectionResult, DetScore, ExplainResult, Market, Meta, RealSummary, RealWindow, RegulateResult, Run, Scores, TenderScreens } from "../types";

export const DETECTORS = ["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting", "pub:variance_screen", "pub:benford"];

export const META: Meta = {
  mechanisms: [
    { name: "honest", collusive: false, in_scope: true },
    { name: "cover_bidding", collusive: true, in_scope: true },
    { name: "price_fixing", collusive: true, in_scope: true },
    { name: "uniform_markup", collusive: true, in_scope: false },
  ],
  limits: { n_firms: [6, 30], n_tenders: [20, 60], cost_spread: [0.02, 0.3] },
  cover_parameters: ["infl_lo", "infl_hi", "gap_lo", "gap_hi"],
  detectors: DETECTORS.map((name) => ({ name, ours: !name.startsWith("pub:"), credited: name.startsWith("pub:") })),
  real_scoreboard_enabled: false,
};

export function makeScores(alarms: string[], score = 0.1): Scores {
  const out: Scores = {};
  for (const d of DETECTORS) {
    const s: DetScore = { score: alarms.includes(d) ? 0.9 : score, threshold: 0.5, alarm: alarms.includes(d) };
    out[d] = s;
  }
  return out;
}

export function makeMarket(opts: { collusive: boolean; n?: number; firms?: number } = { collusive: true }): Market {
  const n = opts.n ?? 25;
  const firms = opts.firms ?? 8;
  return {
    mechanism: opts.collusive ? "cover_bidding" : "honest",
    seed: 7,
    n_firms: firms,
    n_tenders: n,
    bids: Array.from({ length: n }, (_, i) => Array.from({ length: firms }, (_, j) => (j === 7 ? null : 100 + i + j))),
    estimate: Array.from({ length: n }, () => 100),
    winners: Array.from({ length: n }, () => 0),
    truth: {
      collusive: opts.collusive,
      members: opts.collusive ? [1, 2, 4] : [],
      active: Array.from({ length: n }, (_, i) => opts.collusive && i % 5 !== 0),
      parameters: opts.collusive ? { infl_lo: 0.05, infl_hi: 0.15 } : {},
    },
  };
}

export function makeScreens(n: number): TenderScreens {
  const cv = Array.from({ length: n }, (_, i) => 0.05 + i * 0.01);
  return {
    screens: { cv, gap: cv.map((v) => v * 2), rd: cv.map((v) => v * 3), skew: cv, kurt: cv, rdalt: cv, spread: cv },
    cv_rank: Array.from({ length: n }, (_, i) => i + 1),
  };
}

/** A run with scores for tenders 10..n; `finalAlarms` alarm at the last tender, `earlyAlarms` before it. */
export function makeRun(
  opts: { id?: number; n?: number; collusive?: boolean; finalAlarms?: string[]; earlyAlarms?: string[]; withScores?: boolean; done?: boolean } = {},
): Run {
  const n = opts.n ?? 25;
  const scores: Record<number, Scores> = {};
  const ms: Record<number, number> = {};
  if (opts.withScores !== false) {
    for (let t = 10; t <= n; t++) {
      scores[t] = makeScores(t === n ? (opts.finalAlarms ?? []) : (opts.earlyAlarms ?? []));
      ms[t] = 100 + t;
    }
  }
  return {
    id: opts.id ?? 1,
    params: { mechanism: "cover_bidding", n_firms: 8, n_tenders: n, cost_spread: null, seed: 7, cartel_size: null, cover: null },
    market: makeMarket({ collusive: opts.collusive ?? true, n }),
    screens: makeScreens(n),
    scores,
    ms,
    done: opts.done ?? true,
    error: null,
  };
}

/** A small policy: a 2 x 2 grid where only the widest cover gap evades. */
export function makePolicy(): AgentPolicy {
  const arms = [
    { inflation: 0.1, gap: 0.05, overcharge: 0.075, pulls: 5, evasion_rate: 0, mean_reward: 0 },
    { inflation: 0.1, gap: 0.25, overcharge: 0.075, pulls: 5, evasion_rate: 0.4, mean_reward: 0.03 },
    { inflation: 0.25, gap: 0.05, overcharge: 0.1875, pulls: 5, evasion_rate: 0, mean_reward: 0 },
    { inflation: 0.25, gap: 0.25, overcharge: 0.1875, pulls: 5, evasion_rate: 0.8, mean_reward: 0.15 },
  ];
  return {
    generated_with: { rounds: 20, train_seed_start: 1000 },
    definition: {
      regulator: "our four detectors, frozen, 5 % false-alarm thresholds",
      evaded: "none of our four detectors alarms at the end of the market",
      reward: "overcharge (mean winner inflation) if evaded, else 0; a proxy, not a profit",
      cartel: { scheme: "cover_bidding", firms: 12, tenders: 30, size: 4 },
    },
    arms,
    trajectory: Array.from({ length: 20 }, (_, i) => ({ round: i + 1, arm: i % 4, evaded: i % 4 === 3, reward: i % 4 === 3 ? 0.1875 : 0 })),
    best: 3,
    best_params: { infl_lo: 0.125, infl_hi: 0.25, gap_lo: 0.125, gap_hi: 0.25 },
    heldout: {
      seeds: [5000, 5059],
      default_cartel: { n: 60, evasion_rate: 0.13, mean_overcharge: 0.013, overcharge_if_undetected: 0.1, cover: { infl_lo: 0.05, infl_hi: 0.15, gap_lo: 0.02, gap_hi: 0.08 } },
      learned_cartel: { n: 60, evasion_rate: 0.68, mean_overcharge: 0.128, overcharge_if_undetected: 0.1875, cover: { infl_lo: 0.125, infl_hi: 0.25, gap_lo: 0.125, gap_hi: 0.25 } },
    },
  };
}

/** Three rounds of an arms race: the cartel's evasion falls a little each time, honest markets stay quiet. */
export function makeRace(): ArmsRaceResult {
  const arms = [
    { inflation: 0.25, gap: 0.25, overcharge: 0.1875, pulls: 10, evasion_rate: 0.7, mean_reward: 0.13 },
    { inflation: 0.25, gap: 0.05, overcharge: 0.1875, pulls: 10, evasion_rate: 0, mean_reward: 0 },
  ];
  const reg = (n: number) => ({ thresholds: { full_signal_boosting: 0.8 }, n_train: 800 + n, n_collusive: n });
  const rnd = (round: number, before: number, after: number, def: number, honest: number) => ({
    round,
    best_arm: { inflation: 0.25, gap: 0.25, overcharge: 0.1875 },
    arms,
    tries: 200,
    examples_added: 200,
    vs_regulator_before_update: { regulator: reg(200 * (round - 1)), learned_cartel_evasion: before, default_cartel_evasion: def, honest_no_alarm: 0.9 },
    vs_regulator_after_update: { regulator: reg(200 * round), learned_cartel_evasion: after, default_cartel_evasion: def, honest_no_alarm: honest },
  });
  return {
    config: { rounds: 3, pulls: 200, n_heldout: 60, explore: 0.3, far: 0.05 },
    seeds: { train_start: 10000, round_stride: 1000, cartel_held_out: 50000, honest_held_out: 60000 },
    rounds: [rnd(1, 0.7, 0.5, 0.1, 0.9), rnd(2, 0.65, 0.45, 0.07, 0.88), rnd(3, 0.6, 0.4, 0.05, 0.87)],
  };
}

export function makeExplain(name = "full_signal_boosting"): ExplainResult {
  return {
    reference_markets: "honest calibration markets, seed 0",
    detectors: {
      [name]: {
        score: 0.8,
        threshold: 0.5,
        alarm: true,
        groups: [
          { group: "lit", label: "literature screens (CV, skew, kurtosis, relative distance...)", drop: 0.4 },
          { group: "dep", label: "dependence between firms (bid correlation, repeat wins, near ties...)", drop: 0.1 },
          { group: "part", label: "participation (who bids, how often)", drop: -0.02 },
        ],
        features: [
          { name: "lit_cv_mean", value: 0.021, honest_median: 0.06, drop: 0.3 },
          { name: "dep_cobid_min", value: null, honest_median: 0.4, drop: 0.05 },
        ],
      },
    },
  };
}

export function makeRegulate(): RegulateResult {
  const play = (acts: [number, number, number], net: number) => ({
    far: 0.05,
    k: 1,
    net,
    by_kind: {
      honest: { n: 20, acted: acts[0], rate: acts[0] / 20 },
      default_cartel: { n: 20, acted: acts[1], rate: acts[1] / 20 },
      learned_cartel: { n: 20, acted: acts[2], rate: acts[2] / 20 },
    },
  });
  return {
    ...play([3, 18, 9], 24),
    preset: play([4, 19, 12], 27),
    curve: [
      { far: 0.01, k: 4, honest: 0, default_cartel: 0.5, learned_cartel: 0.1, net: 12 },
      { far: 0.05, k: 1, honest: 0.2, default_cartel: 0.95, learned_cartel: 0.6, net: 27 },
      { far: 0.2, k: 1, honest: 0.5, default_cartel: 1, learned_cartel: 0.9, net: 26 },
    ],
    detectors: ["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting"],
  };
}

export function makeDefection(): DefectionResult {
  const base = (price: number, payoff: number, alarm: number) => ({ n: 60, price, member_payoff: payoff, defection_rate: 0, war_share: 0, alarm_rate: alarm, timelines: ["CCCC"] });
  const run = (size: number, punish: number, seed: number, defection: number, war: number) => ({
    n: 60,
    price: 0.99,
    member_payoff: 0.008,
    defection_rate: defection,
    war_share: war,
    alarm_rate: 0.2,
    timelines: ["DPPC-"],
    size,
    punish,
    seed,
  });
  return {
    config: { episodes: 500, eval: 60, seeds: 2, sizes: [4, 12], punish: [0, 3] },
    baselines: {
      comply_4: base(1.005, 0.007, 0.9),
      honest_4: base(0.985, 0.008, 0.1),
      comply_12: base(1.2, 0.02, 1),
      honest_12: base(0.99, 0.008, 0.1),
    },
    runs: [
      run(4, 0, 0, 0.9, 0),
      run(4, 0, 1, 0.8, 0),
      run(4, 3, 0, 0.7, 0.6),
      run(4, 3, 1, 0.5, 0.5),
      run(12, 0, 0, 0.4, 0),
      run(12, 0, 1, 0.6, 0),
      run(12, 3, 0, 0.1, 0.2),
      run(12, 3, 1, 0.3, 0.4),
    ],
  };
}

export function makeRealSummary(): RealSummary {
  const country = (title: string, shares: number[]) => ({
    title,
    format: "first price: the lowest bid always wins",
    tenders: 101,
    bids: 683,
    firms: 272,
    collusive_tender_share: 0.33,
    window: 30,
    stride: 5,
    window_starts: shares.map((_, i) => i * 5),
    window_collusive_share: shares,
  });
  return {
    available: true,
    source: "Garcia Rodriguez et al. (2022)",
    countries: {
      italy: country("Italy (Turin road works)", [0.1, 0.9, 0.4, 0.0]),
      brazil: country("Brazil (Petrobras)", [0.2, 0.2, 0.5]),
      japan: country("Japan (Okinawa)", [0.0, 0.1]),
    },
    scores: {
      "CV screen (credited)|italy": 0.63,
      "full_signal_boosting|italy": 0.473,
      "bandit_selected_boosting|italy": 0.451,
      "pub:variance_screen|italy": 0.62,
      "CV screen (credited)|brazil": 0.894,
      "full_signal_boosting|brazil": 0.95,
    },
  };
}

export function makeRealWindow(country = "italy", start = 5): RealWindow {
  const market = makeMarket({ collusive: true, n: 25, firms: 8 });
  return {
    market: { ...market, mechanism: `real_${country}`, seed: start, labels: ["#12", "#31", "#40", "#55", "#60", "#71", "#80", "others (130)"], n_bids: Array.from({ length: 25 }, () => 70) },
    scoring: { bids: market.bids, estimate: market.estimate, seed: start },
    info: { country, start, firms_in_window: 138, firms_shown: 7, tender_ids: Array.from({ length: 25 }, (_, i) => i + 1), labelled_collusive_tenders: 12 },
  };
}
