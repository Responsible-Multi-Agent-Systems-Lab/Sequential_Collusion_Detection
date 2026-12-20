/** The timeline of one tender: pure functions, no DOM. Times are in milliseconds at the given speed. */

export const BASE = {
  notice: 320, // the estimate is posted
  stagger: 70, // gap between sealed bids leaving their lanes
  flight: 520, // a sealed bid travelling to its price
  flip: 180, // the envelope opening
  rank: 60, // pause before ranking
  evidence: 120, // gauges update
  evaluate: 260, // detectors take the tender in
  settle: 500, // dots slide into the history
  tail: 160,
  minimum: 2400,
};
export const MIN_SCORED_TENDERS = 10;

export interface Flight {
  firm: number;
  ratio: number; // bid / public estimate
  rank: number; // 1 = lowest bid
  launchAt: number;
  landAt: number;
  openedAt: number;
}

export interface Beats {
  duration: number;
  noticeDur: number;
  flights: Flight[];
  winnerAt: number;
  evidenceAt: number;
  evalAt: number;
  settleAt: number;
  winner: number | null;
}

export function buildBeats(row: (number | null)[], estimate: number, winner: number, speed: number): Beats {
  const f = 1 / Math.max(speed, 0.1);
  const bidders = row.map((b, firm) => ({ firm, b })).filter((x): x is { firm: number; b: number } => x.b !== null);
  const byPrice = [...bidders].sort((a, b) => a.b - b.b || a.firm - b.firm);
  const rankOf = new Map(byPrice.map((x, i) => [x.firm, i + 1]));
  const flights: Flight[] = bidders.map((x, k) => {
    const launchAt = (BASE.notice + k * BASE.stagger) * f;
    const landAt = launchAt + BASE.flight * f;
    return { firm: x.firm, ratio: x.b / estimate, rank: rankOf.get(x.firm)!, launchAt, landAt, openedAt: landAt + BASE.flip * f };
  });
  const lastOpen = flights.reduce((m, x) => Math.max(m, x.openedAt), BASE.notice * f);
  const winnerAt = lastOpen + BASE.rank * f;
  const evidenceAt = winnerAt + BASE.evidence * f;
  const evalAt = evidenceAt + BASE.evaluate * f;
  const settleAt = evalAt + BASE.settle * f;
  return {
    duration: Math.max(settleAt + BASE.tail * f, BASE.minimum * f),
    noticeDur: BASE.notice * f,
    flights,
    winnerAt,
    evidenceAt,
    evalAt,
    settleAt,
    winner: bidders.some((x) => x.firm === winner) ? winner : null,
  };
}

export type FlightPhase = "waiting" | "flying" | "opening" | "open";
export interface FlightState {
  phase: FlightPhase;
  u: number; // progress within the phase, 0 to 1
}

export function flightState(fl: Flight, elapsed: number): FlightState {
  if (elapsed < fl.launchAt) return { phase: "waiting", u: 0 };
  if (elapsed < fl.landAt) return { phase: "flying", u: (elapsed - fl.launchAt) / (fl.landAt - fl.launchAt) };
  if (elapsed < fl.openedAt) return { phase: "opening", u: (elapsed - fl.landAt) / (fl.openedAt - fl.landAt) };
  return { phase: "open", u: 1 };
}

/** Which beat is active, for captions and the tape. */
export function activeBeat(b: Beats, elapsed: number): "notice" | "bids" | "ranked" | "evidence" | "evaluate" | "settle" | "done" {
  if (elapsed < b.noticeDur) return "notice";
  if (elapsed < b.winnerAt) return "bids";
  if (elapsed < b.evidenceAt) return "ranked";
  if (elapsed < b.evalAt) return "evidence";
  if (elapsed < b.settleAt) return "evaluate";
  return elapsed < b.duration ? "settle" : "done";
}

export const easeOut = (u: number) => 1 - Math.pow(1 - Math.min(Math.max(u, 0), 1), 3);
