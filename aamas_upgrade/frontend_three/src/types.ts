export interface Mechanism {
  name: string;
  collusive: boolean;
  in_scope: boolean;
}
export interface DetectorInfo {
  name: string;
  ours: boolean;
  credited: boolean;
}
export interface Meta {
  mechanisms: Mechanism[];
  limits: Record<string, [number, number]>;
  cover_parameters: string[];
  detectors: DetectorInfo[];
  real_scoreboard_enabled: boolean;
}
export interface Market {
  mechanism: string;
  seed: number;
  n_firms: number;
  n_tenders: number;
  bids: (number | null)[][];
  estimate: number[];
  winners: number[];
  labels?: string[]; // real windows: firm ids on the stage (default F1, F2, ...)
  n_bids?: number[]; // real windows: the true number of bids per tender

  truth: {
    collusive: boolean;
    members: number[];
    active: boolean[];
    parameters: Record<string, number>;
  };
}
export interface DetScore {
  score: number;
  threshold: number;
  alarm: boolean;
}
export type Scores = Record<string, DetScore>;

/** The seven literature screens of each tender's own bids, and the CV rank (1 = tightest). */
export interface TenderScreens {
  screens: Record<string, (number | null)[]>;
  cv_rank: (number | null)[];
}

export type StreamEvent =
  | ({ type: "screens" } & TenderScreens)
  | { type: "checkpoint"; tenders: number; scores: Scores; ms: number }
  | { type: "done"; tenders: number }
  | { type: "error"; detail: string };

export interface Scoreboard {
  simulated_macro_auc: Record<string, number>;
  real: Record<string, number> | null;
}
export interface SimParams {
  mechanism: string;
  n_firms: number;
  n_tenders: number;
  cost_spread: number | null;
  seed: number;
  cartel_size: number | null;
  cover: Record<string, number> | null;
}

export interface TourStory {
  id: string;
  title: string;
  caption: string;
  /** As written by scripts/tools/make_demo_tour.py: optional keys may be missing. */
  params: Partial<SimParams> & Pick<SimParams, "mechanism" | "n_firms" | "n_tenders" | "seed">;
  recorded: {
    outcome: string;
    alarmed_ours: string[];
    first_alarm_tender: Record<string, number | null>;
    final: Record<string, { score: number; alarm: boolean }>;
  };
}
export interface Tour {
  stories: TourStory[];
}

/** One run of the market, with everything the stream has delivered so far. */
export interface Run {
  id: number;
  params: SimParams;
  market: Market;
  screens: TenderScreens | null;
  scores: Record<number, Scores>; // by number of tenders seen
  ms: Record<number, number>; // server time per prefix
  done: boolean;
  error: string | null;
}

export interface AgentArm {
  inflation: number;
  gap: number;
  overcharge: number;
  pulls: number;
  evasion_rate: number | null;
  mean_reward: number | null;
}
export interface AgentEvaluation {
  n: number;
  evasion_rate: number;
  mean_overcharge: number;
  overcharge_if_undetected: number;
  cover: Record<string, number>;
}
/** What the adaptive cartel agent learned (demo/backend/agent_policy.json). */
export interface AgentPolicy {
  generated_with: { rounds: number; train_seed_start: number };
  definition: { regulator: string; evaded: string; reward: string; cartel: { scheme: string; firms: number; tenders: number; size: number } };
  arms: AgentArm[];
  trajectory: { round: number; arm: number; evaded: boolean; reward: number }[];
  best: number;
  best_params: Record<string, number>;
  heldout: { seeds: [number, number]; default_cartel: AgentEvaluation; learned_cartel: AgentEvaluation };
}

export interface RaceRegulatorView {
  regulator: { thresholds: Record<string, number>; n_train: number; n_collusive: number };
  learned_cartel_evasion: number;
  default_cartel_evasion: number;
  honest_no_alarm: number;
}
export interface RaceRound {
  round: number;
  best_arm: { inflation: number; gap: number; overcharge: number };
  arms: AgentArm[];
  tries: number;
  examples_added: number;
  vs_regulator_before_update: RaceRegulatorView;
  vs_regulator_after_update: RaceRegulatorView;
}
/** The arms race between the learning cartel and the retraining regulator (aamas_upgrade/results/arms_race.json). */
export interface ArmsRaceResult {
  config: { rounds: number; pulls: number; n_heldout: number; explore: number; far: number };
  seeds: Record<string, number>;
  rounds: RaceRound[];
  seconds?: number;
}

export interface ChallengeResult {
  inflation: number;
  gap: number;
  markets: number;
  evaded: number;
  evasion_rate: number;
  overcharge_if_undetected: number;
  score: number;
  results: { seed: number; evaded: boolean; alarmed: string[] }[];
  reference?: {
    n: number;
    default_cartel: { evasion_rate: number; score: number };
    learned_cartel: { evasion_rate: number; score: number };
  };
}

export interface ExplainGroup {
  group: string;
  label: string;
  drop: number;
}
export interface ExplainFeature {
  name: string;
  value: number | null;
  honest_median: number;
  drop: number;
}
export interface ExplainDetector {
  score: number;
  threshold: number;
  alarm: boolean;
  groups: ExplainGroup[];
  features: ExplainFeature[];
}
export interface ExplainResult {
  detectors: Record<string, ExplainDetector>;
  reference_markets: string;
}

export interface RegulateKind {
  n: number;
  acted: number;
  rate: number | null;
}
export interface RegulatePlay {
  far: number;
  k: number;
  by_kind: Record<string, RegulateKind>;
  net: number;
}
export interface RegulateCurvePoint {
  far: number;
  k: number;
  honest: number | null;
  default_cartel: number | null;
  learned_cartel: number | null;
  net: number;
}
export interface RegulateResult extends RegulatePlay {
  preset: RegulatePlay;
  curve: RegulateCurvePoint[];
  detectors: string[];
}

export interface DefectionEval {
  n: number;
  price: number;
  member_payoff: number;
  defection_rate: number;
  war_share: number;
  alarm_rate?: number;
  timelines: string[];
}
export interface DefectionRun extends DefectionEval {
  size: number;
  punish: number;
  seed: number;
}
export interface DefectionResult {
  config: { episodes: number; eval: number; seeds: number; sizes: number[]; punish: number[] };
  baselines: Record<string, DefectionEval>;
  runs: DefectionRun[];
}

export interface RealCountry {
  title: string;
  format: string;
  tenders: number;
  bids: number;
  firms: number;
  collusive_tender_share: number;
  window: number;
  stride: number;
  window_starts: number[];
  window_collusive_share: number[];
}
export interface RealSummary {
  available: boolean;
  data_dir?: string;
  countries?: Record<string, RealCountry>;
  scores?: Record<string, number>;
  source?: string;
}
export interface RealWindow {
  market: Market;
  scoring: { bids: (number | null)[][]; estimate: number[]; seed: number };
  info: { country: string; start: number; firms_in_window: number; firms_shown: number; tender_ids: number[]; labelled_collusive_tenders: number };
}

export interface LiveQ {
  winner: [number, number]; // value of complying, of defecting, for the designated winner
  cover: [number, number]; // the same for a cover member
}
export interface LiveRecorded {
  n_runs: number;
  defection_rate: { mean: number; min: number; max: number };
  war_share: { mean: number; min: number; max: number };
  price: { mean: number; min: number; max: number };
  alarm_rate?: { mean: number; min: number; max: number };
}
export interface LiveProgress {
  type: "progress";
  episode: number;
  epsilon: number;
  defection_rate: number;
  war_share: number;
  price: number;
  member_payoff: number;
  q: LiveQ;
}
export interface LiveResult extends DefectionEval {
  type: "result";
  q: LiveQ;
  recorded: LiveRecorded | null;
}
export type LiveEvent =
  | { type: "start"; episodes: number; punish: number; size: number }
  | LiveProgress
  | { type: "evaluating" }
  | LiveResult
  | { type: "done" }
  | { type: "error"; detail: string };
export interface LiveRequest {
  punish: number;
  size: 4 | 12;
  episodes: number;
  seed: number;
  alarm: boolean;
}

export interface RaceSide {
  learned_cartel_evasion: number;
  default_cartel_evasion: number;
  honest_no_alarm: number;
}
export interface RaceRecorded {
  n_runs: number;
  evasion_vs_original: number;
  evasion_after_last_update: number;
  default_after_last: number;
  honest_quiet_last: number;
}
export interface LiveRaceRound {
  type: "round";
  round: number;
  best_arm: { inflation: number; gap: number };
  examples_added: number;
  before: RaceSide;
  after: RaceSide;
}
export interface RaceLearning {
  type: "learning";
  round: number;
  tries_done: number;
  tries: number;
  evasion_so_far: number;
  best_arm: { inflation: number; gap: number };
  settings_tried: number;
}
export type RaceEvent =
  | { type: "start"; rounds: number; tries: number; batch: number; heldout: number; arms: number; recorded: RaceRecorded | null }
  | { type: "round_start"; round: number }
  | RaceLearning
  | { type: "retraining"; round: number }
  | LiveRaceRound
  | { type: "done" }
  | { type: "error"; detail: string };
export interface RaceRequest {
  rounds: number;
  tries: number;
  heldout: number;
  seed: number;
}
