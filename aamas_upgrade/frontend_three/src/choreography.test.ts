import { describe, expect, it } from "vitest";

import { activeBeat, BASE, buildBeats, flightState } from "./choreography";

const ROW = [102, null, 98, 120, null, 98];

describe("buildBeats", () => {
  const b = buildBeats(ROW, 100, 2, 1);

  it("sends one sealed bid per firm that bid, staggered in firm order", () => {
    expect(b.flights.map((f) => f.firm)).toEqual([0, 2, 3, 5]);
    expect(b.flights.map((f) => f.launchAt)).toEqual([0, 1, 2, 3].map((k) => BASE.notice + k * BASE.stagger));
    for (const f of b.flights) expect(f.landAt - f.launchAt).toBe(BASE.flight);
  });

  it("ranks by price with ties broken by firm number, and names the winner only if it bid", () => {
    const rank = Object.fromEntries(b.flights.map((f) => [f.firm, f.rank]));
    expect(rank).toEqual({ 2: 1, 5: 2, 0: 3, 3: 4 });
    expect(b.winner).toBe(2);
    expect(buildBeats(ROW, 100, 1, 1).winner).toBeNull(); // firm 1 did not bid
  });

  it("stores the ratio to the public estimate", () => {
    expect(b.flights.find((f) => f.firm === 3)!.ratio).toBeCloseTo(1.2);
  });

  it("orders the beats and never ends before the minimum", () => {
    expect(b.winnerAt).toBeGreaterThan(Math.max(...b.flights.map((f) => f.openedAt)));
    expect(b.evidenceAt).toBeGreaterThan(b.winnerAt);
    expect(b.evalAt).toBeGreaterThan(b.evidenceAt);
    expect(b.settleAt).toBeGreaterThan(b.evalAt);
    expect(b.duration).toBeGreaterThanOrEqual(BASE.minimum);
  });

  it("scales every time by 1 / speed", () => {
    const fast = buildBeats(ROW, 100, 2, 4);
    expect(fast.duration).toBeCloseTo(b.duration / 4);
    expect(fast.flights[3].landAt).toBeCloseTo(b.flights[3].landAt / 4);
    expect(buildBeats(ROW, 100, 2, 0.5).evalAt).toBeCloseTo(b.evalAt * 2);
  });

  it("handles a tender with no bids at all", () => {
    const none = buildBeats([null, null], 100, 0, 1);
    expect(none.flights).toEqual([]);
    expect(none.winner).toBeNull();
    expect(none.duration).toBeGreaterThanOrEqual(BASE.minimum);
  });
});

describe("flightState", () => {
  const f = buildBeats(ROW, 100, 2, 1).flights[0];
  it("moves waiting, flying, opening, open", () => {
    expect(flightState(f, f.launchAt - 1)).toEqual({ phase: "waiting", u: 0 });
    expect(flightState(f, f.launchAt + BASE.flight / 2)).toEqual({ phase: "flying", u: 0.5 });
    expect(flightState(f, f.landAt + BASE.flip / 2)).toEqual({ phase: "opening", u: 0.5 });
    expect(flightState(f, f.openedAt + 1)).toEqual({ phase: "open", u: 1 });
  });
});

describe("activeBeat", () => {
  const b = buildBeats(ROW, 100, 2, 1);
  it("walks through the named beats in order", () => {
    const seq = [0, BASE.notice + 10, b.winnerAt + 1, b.evidenceAt + 1, b.evalAt + 1, b.settleAt + 1, b.duration + 1].map((t) => activeBeat(b, t));
    expect(seq).toEqual(["notice", "bids", "ranked", "evidence", "evaluate", "settle", "done"]);
  });
});
