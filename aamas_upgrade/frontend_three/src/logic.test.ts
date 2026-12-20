import { describe, expect, it } from "vitest";

import { armsRaceReading, bannerState, cartelRun, firstAlarm, lensLegend, runningMean, tapeLines, verdictBands, wilson, withDefaults } from "./logic";
import { makeRace, makeRun, makeScores } from "./test/fixtures";

describe("verdictBands", () => {
  it("merges consecutive tenders with the same verdict into one band and skips none", () => {
    expect(verdictBands(["none", "caught", "caught", "missed", "none"], 5)).toEqual([
      { from: 1.5, to: 3.5, kind: "caught" },
      { from: 3.5, to: 4.5, kind: "missed" },
    ]);
  });
  it("ignores tenders after t, and starts a new band after a gap", () => {
    expect(verdictBands(["missed", "missed", "none", "missed"], 2)).toEqual([{ from: 0.5, to: 2.5, kind: "missed" }]);
    expect(verdictBands(["missed", "none", "missed"], 3)).toEqual([
      { from: 0.5, to: 1.5, kind: "missed" },
      { from: 2.5, to: 3.5, kind: "missed" },
    ]);
    expect(verdictBands(["none", "none"], 2)).toEqual([]);
  });
});

describe("lensLegend", () => {
  // the fixture's cartel is active in every tender except 1, 6, 11, 16 and 21
  it("counts the tenders played in which collusion was active", () => {
    expect(lensLegend(makeRun(), 6)).toBe("collusion active: 4 of 6 tenders played");
    expect(lensLegend(makeRun(), 0)).toBe("collusion active");
  });
  it("says so when the market is honest", () => {
    expect(lensLegend(makeRun({ collusive: false }), 6)).toBe("no collusion in this market");
  });
  it("says the red marks are the source's own labels for a real window", () => {
    const real = makeRun();
    real.params = { ...real.params, mechanism: "real_italy" };
    expect(lensLegend(real, 6)).toBe("labelled collusive in the source: 4 of 6 tenders played");
    const none = makeRun({ collusive: false });
    none.params = { ...none.params, mechanism: "real_italy" };
    expect(lensLegend(none, 6)).toBe("no tender in this window is labelled collusive");
  });
});

describe("bannerState", () => {
  it("covers the four cases", () => {
    expect(bannerState(true, 0)).toBe("evaded");
    expect(bannerState(true, 3)).toBe("caught");
    expect(bannerState(false, 0)).toBe("honest_quiet");
    expect(bannerState(false, 1)).toBe("false_alarm");
  });
});

describe("tapeLines", () => {
  it("writes one line per tender with the estimate, bids, lowest bid and winner", () => {
    const lines = tapeLines(makeRun({ withScores: false }), 3);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ tender: 1, kind: "tender" });
    expect(lines[0].text).toContain("T01");
    expect(lines[0].text).toContain("estimate 100.0");
    expect(lines[0].text).toContain("7 bids"); // firm 8 did not bid
    expect(lines[0].text).toContain("winner F1");
  });

  it("adds an ALARM line when one of our detectors starts alarming and a clear line when it stops", () => {
    const run = makeRun({ n: 14, withScores: false });
    run.scores = { 10: makeScores([]), 11: makeScores(["full_signal_boosting"]), 12: makeScores(["full_signal_boosting"]), 13: makeScores([]) };
    const lines = tapeLines(run, 14);
    const events = lines.filter((l) => l.kind !== "tender").map((l) => [l.tender, l.kind, l.text.includes("Full-Signal Boosting")]);
    expect(events).toEqual([
      [11, "alarm", true],
      [13, "clear", true],
    ]);
  });

  it("does not write lines for published methods or for tenders not yet played", () => {
    const run = makeRun({ n: 12, withScores: false });
    run.scores = { 10: makeScores([]), 11: makeScores(["pub:benford"]) };
    expect(tapeLines(run, 11).filter((l) => l.kind === "alarm")).toEqual([]);
    expect(tapeLines(run, 5)).toHaveLength(5);
  });
});

describe("firstAlarm", () => {
  it("is the first tender at which any of our four alarmed", () => {
    const run = makeRun({ n: 15, withScores: false });
    run.scores = { 10: makeScores([]), 12: makeScores(["pub:benford"]), 13: makeScores(["logistic_dependence"]), 14: makeScores(["full_signal_boosting"]) };
    expect(firstAlarm(run)).toBe(13);
  });
  it("is null when none alarmed", () => {
    expect(firstAlarm(makeRun())).toBeNull();
  });
});

describe("withDefaults", () => {
  it("fills the optional parameters a tour file leaves out and keeps the ones it has", () => {
    const filled = withDefaults({ mechanism: "rotation", n_firms: 10, n_tenders: 25, seed: 3, cartel_size: 4 });
    expect(filled).toEqual({ mechanism: "rotation", n_firms: 10, n_tenders: 25, seed: 3, cartel_size: 4, cost_spread: null, cover: null });
  });
});

describe("runningMean", () => {
  it("averages the last window values, and fewer at the start", () => {
    expect(runningMean([2, 4, 6, 8], 2)).toEqual([2, 3, 5, 7]);
    expect(runningMean([1, 1, 1], 10)).toEqual([1, 1, 1]);
    expect(runningMean([], 3)).toEqual([]);
  });
});

describe("cartelRun", () => {
  it("builds the desk market from the policy's cartel shape", () => {
    const policy = { definition: { cartel: { firms: 12, tenders: 30, size: 4 } } };
    expect(cartelRun(policy, { gap_hi: 0.2 }, 9)).toEqual({ mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, cost_spread: null, seed: 9, cartel_size: 4, cover: { gap_hi: 0.2 } });
  });
});

describe("wilson", () => {
  it("brackets the share and narrows with more markets", () => {
    const [lo, hi] = wilson(0.5, 100);
    expect(lo).toBeLessThan(0.5);
    expect(hi).toBeGreaterThan(0.5);
    expect(hi - lo).toBeLessThan(0.25);
    expect(wilson(0.5, 400)[1] - wilson(0.5, 400)[0]).toBeLessThan(hi - lo);
  });
  it("stays inside 0 to 1 and handles no data", () => {
    expect(wilson(0, 60)[0]).toBeCloseTo(0, 10);
    expect(wilson(1, 60)[1]).toBeCloseTo(1, 10);
    expect(wilson(0.5, 0)).toEqual([0, 1]);
  });
});

describe("armsRaceReading", () => {
  it("reads round 1, the last round, the default cartel and honest markets off the numbers", () => {
    const lines = armsRaceReading(makeRace());
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("evaded 70% of fresh markets");
    expect(lines[0]).toContain("the same setting evaded 50%");
    expect(lines[1]).toContain("Round 3");
    expect(lines[2]).toContain("10% of fresh markets after round 1 and 5% after round 3");
    expect(lines[3]).toContain("No large change in false alarms");
  });
  it("skips the last-round line for a single round and handles an empty result", () => {
    const one = makeRace();
    one.rounds = one.rounds.slice(0, 1);
    expect(armsRaceReading(one)).toHaveLength(3);
    const none = makeRace();
    none.rounds = [];
    expect(armsRaceReading(none)).toEqual(["No rounds were recorded."]);
  });
});
