import { afterEach, describe, expect, it, vi } from "vitest";

import { getAgent, getArmsRace, getMeta, postChallenge, getTour, parseSse, simulate, streamScores, getRealSummary, getRealWindow, streamRealScores, streamLiveDefection, streamLiveRace } from "./api";
import { makeMarket, makeRealWindow } from "./test/fixtures";
import type { StreamEvent } from "./types";

function mockFetch(status: number, body: unknown) {
  const fn = vi.fn().mockResolvedValue({ ok: status >= 200 && status < 300, status, statusText: "Status text", json: async () => body });
  vi.stubGlobal("fetch", fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("GETs meta and the tour without a body", async () => {
    const fn = mockFetch(200, { stories: [] });
    await getMeta();
    await getTour();
    await getAgent();
    await getArmsRace();
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["/api/meta", "/api/tour", "/api/agent", "/api/armsrace"]);
    expect(fn.mock.calls[0][1]).toMatchObject({ method: "GET", body: undefined });
  });

  it("POSTs simulation parameters as JSON", async () => {
    const fn = mockFetch(200, makeMarket());
    const params = { mechanism: "rotation", n_firms: 10, n_tenders: 25, cost_spread: null, seed: 3, cartel_size: null, cover: null };
    await simulate(params);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/simulate");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual(params);
  });

  it("turns a string detail into the error message, else the status text", async () => {
    mockFetch(422, { detail: "n_firms must be between 6 and 30" });
    await expect(getMeta()).rejects.toThrow("n_firms must be between 6 and 30");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 500, statusText: "Boom", json: async () => { throw new Error("no json"); } }));
    await expect(getMeta()).rejects.toThrow("Boom");
  });
});

describe("parseSse", () => {
  const ev = (o: unknown) => "data: " + JSON.stringify(o) + "\n\n";
  it("returns complete events and keeps the unfinished tail", () => {
    const tail = "data: " + '{"type":"che';
    const { events, rest } = parseSse(ev({ type: "done", tenders: 3 }) + tail);
    expect(events).toEqual([{ type: "done", tenders: 3 }]);
    expect(rest).toBe(tail);
  });
  it("skips blocks without a data line", () => {
    expect(parseSse(": comment\n\n" + ev({ type: "done", tenders: 1 })).events).toHaveLength(1);
  });
});

function streamBody(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      chunks.forEach((x) => c.enqueue(enc.encode(x)));
      c.close();
    },
  });
}

describe("streamScores", () => {
  it("delivers events in order even when an event is split across chunks", async () => {
    const e1 = { type: "screens", screens: { cv: [0.1] }, cv_rank: [1] };
    const e2 = { type: "checkpoint", tenders: 10, scores: {}, ms: 12.5 };
    const e3 = { type: "done", tenders: 10 };
    const text = [e1, e2, e3].map((e) => "data: " + JSON.stringify(e) + "\n\n").join("");
    const cut = Math.floor(text.length / 2);
    const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, body: streamBody([text.slice(0, cut), text.slice(cut)]) });
    vi.stubGlobal("fetch", fn);
    const seen: StreamEvent[] = [];
    await streamScores(makeMarket(), (e) => seen.push(e));
    expect(seen).toEqual([e1, e2, e3]);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/score/stream");
    expect(Object.keys(JSON.parse(init.body)).sort()).toEqual(["bids", "estimate", "seed"]);
  });

  it("throws the server's message on a bad request and when the browser gives no stream", async () => {
    mockFetch(422, { detail: "bad market" });
    await expect(streamScores(makeMarket(), () => {})).rejects.toThrow("bad market");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200, body: null }));
    await expect(streamScores(makeMarket(), () => {})).rejects.toThrow(/no response stream/);
  });
});

describe("postChallenge", () => {
  it("POSTs the two settings as JSON", async () => {
    const fn = mockFetch(200, { evaded: 1 });
    await postChallenge(0.2, 0.15);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/challenge");
    expect(JSON.parse(init.body)).toEqual({ inflation: 0.2, gap: 0.15 });
  });
});

describe("real tenders", () => {
  it("asks for the summary and for one window by country and start", async () => {
    const fn = mockFetch(200, { available: false });
    expect(await getRealSummary()).toEqual({ available: false });
    expect(fn.mock.calls[0][0]).toBe("/api/real/summary");
    await getRealWindow("italy", 25);
    expect(fn.mock.calls[1][0]).toBe("/api/real/window?country=italy&start=25");
  });

  it("streams the whole window to the real stream route with its country", async () => {
    const e = { type: "done", tenders: 30 };
    const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, body: streamBody(["data: " + JSON.stringify(e) + "\n\n"]) });
    vi.stubGlobal("fetch", fn);
    const seen: StreamEvent[] = [];
    await streamRealScores(makeRealWindow("brazil", 10), (x) => seen.push(x));
    expect(seen).toEqual([e]);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/real/stream");
    const body = JSON.parse(init.body);
    expect(body.country).toBe("brazil");
    expect(body.seed).toBe(10);
    expect(Object.keys(body).sort()).toEqual(["bids", "country", "estimate", "seed"]);
  });
});

describe("live defection", () => {
  it("posts the settings to the live route and delivers the events in order", async () => {
    const e1 = { type: "start", episodes: 50, punish: 3, size: 4 };
    const e2 = { type: "progress", episode: 10 };
    const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, body: streamBody(["data: " + JSON.stringify(e1) + "\n\n" + "data: " + JSON.stringify(e2) + "\n\n"]) });
    vi.stubGlobal("fetch", fn);
    const seen: unknown[] = [];
    await streamLiveDefection({ punish: 3, size: 4, episodes: 50, seed: 1, alarm: false }, (e) => seen.push(e));
    expect(seen).toEqual([e1, e2]);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/defection/live");
    expect(JSON.parse(init.body)).toEqual({ punish: 3, size: 4, episodes: 50, seed: 1, alarm: false });
  });

  it("throws the server's message when another run is in progress", async () => {
    mockFetch(429, { detail: "another live run is in progress; try again in a moment" });
    await expect(streamLiveDefection({ punish: 3, size: 4, episodes: 50, seed: 0, alarm: true }, () => {})).rejects.toThrow("another live run is in progress");
  });
});

describe("live race", () => {
  it("posts the race settings to the live race route and delivers the events", async () => {
    const e1 = { type: "start", rounds: 2 };
    const e2 = { type: "done" };
    const fn = vi.fn().mockResolvedValue({ ok: true, status: 200, body: streamBody(["data: " + JSON.stringify(e1) + "\n\n" + "data: " + JSON.stringify(e2) + "\n\n"]) });
    vi.stubGlobal("fetch", fn);
    const seen: unknown[] = [];
    await streamLiveRace({ rounds: 2, tries: 48, heldout: 24, seed: 1 }, (e) => seen.push(e));
    expect(seen).toEqual([e1, e2]);
    const [url, init] = fn.mock.calls[0];
    expect(url).toBe("/api/armsrace/live");
    expect(JSON.parse(init.body)).toEqual({ rounds: 2, tries: 48, heldout: 24, seed: 1 });
  });
});
