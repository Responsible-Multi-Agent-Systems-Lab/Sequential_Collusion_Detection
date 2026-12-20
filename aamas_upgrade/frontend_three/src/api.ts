import type { AgentPolicy, ArmsRaceResult, ChallengeResult, DefectionResult, ExplainResult, LiveEvent, LiveRequest, Market, RaceEvent, RaceRequest, Meta, RealSummary, RealWindow, RegulateResult, Scoreboard, SimParams, StreamEvent, Tour } from "./types";

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(await errorText(res));
  return res.json() as Promise<T>;
}

async function errorText(res: Response): Promise<string> {
  let detail = res.statusText;
  try {
    const j = await res.json();
    detail = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
  } catch {
    /* keep the status text */
  }
  return detail;
}

export const getMeta = () => call<Meta>("/api/meta");
export const getScoreboard = () => call<Scoreboard>("/api/scoreboard");
export const getTour = () => call<Tour>("/api/tour");
export const getAgent = () => call<AgentPolicy>("/api/agent");
export const getArmsRace = () => call<ArmsRaceResult>("/api/armsrace");
export const postChallenge = (inflation: number, gap: number) => call<ChallengeResult>("/api/challenge", { inflation, gap });
export const postExplain = (m: Market) => call<ExplainResult>("/api/explain", { bids: m.bids, estimate: m.estimate, seed: m.seed, checkpoints: false });
export const postRegulate = (far: number, k: number) => call<RegulateResult>("/api/regulate", { far, k });
export const getDefection = () => call<DefectionResult>("/api/defection");
export const getRealSummary = () => call<RealSummary>("/api/real/summary");
export const getRealWindow = (country: string, start: number) => call<RealWindow>(`/api/real/window?country=${encodeURIComponent(country)}&start=${start}`);
export const simulate = (p: SimParams) => call<Market>("/api/simulate", p);

/** Split a server-sent-events buffer into complete events and the unfinished rest. */
export function parseSse<T = StreamEvent>(buffer: string): { events: T[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: T[] = [];
  for (const block of parts) {
    const line = block.split("\n").find((l) => l.startsWith("data: "));
    if (line) events.push(JSON.parse(line.slice(6)) as T);
  }
  return { events, rest };
}

async function streamEvents<T = StreamEvent>(url: string, body: unknown, onEvent: (e: T) => void, signal?: AbortSignal): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new Error(await errorText(res));
  if (!res.body) throw new Error("the browser returned no response stream");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse<T>(buffer);
    buffer = rest;
    events.forEach(onEvent);
  }
}

/** Stream the detectors' scores for a market: one event per tender from the 10th. */
export const streamScores = (m: Market, onEvent: (e: StreamEvent) => void, signal?: AbortSignal) =>
  streamEvents("/api/score/stream", { bids: m.bids, estimate: m.estimate, seed: m.seed }, onEvent, signal);

/** The same for a real window: all firms of the window, scored by our detectors (a new window takes about a minute). */
export const streamRealScores = (w: RealWindow, onEvent: (e: StreamEvent) => void, signal?: AbortSignal) =>
  streamEvents("/api/real/stream", { ...w.scoring, country: w.info.country }, onEvent, signal);

/** Train the learning cartel members live on the server and stream their progress (one run at a time). */
export const streamLiveDefection = (req: LiveRequest, onEvent: (e: LiveEvent) => void, signal?: AbortSignal) =>
  streamEvents<LiveEvent>("/api/defection/live", req, onEvent, signal);

/** Run a small arms race live: a learning cartel against a regulator that retrains, round by round (one run at a time). */
export const streamLiveRace = (req: RaceRequest, onEvent: (e: RaceEvent) => void, signal?: AbortSignal) =>
  streamEvents<RaceEvent>("/api/armsrace/live", req, onEvent, signal);
