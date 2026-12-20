import { describe, expect, it } from "vitest";

import { ANY_OURS, auc, confusion, finalVerdict, firstAlarm, ledgerRates, lensSummary, rates, reading, regulatorLabel, regulatorList, rocCurve, runRecord, scoredTenders, tenderVerdicts, type RunData } from "./metrics";

// Scores start after 10 tenders, so a run of 14 tenders has scored tenders 10..14 and `active` has 14 entries.
function run(active: boolean[], per: Record<string, [score: number, alarm: boolean, threshold?: number][]>): RunData {
  const scores: RunData["scores"] = {};
  const first = active.length - Math.max(0, ...Object.values(per).map((v) => v.length)) + 1;
  Object.entries(per).forEach(([det, rows]) => {
    rows.forEach(([score, alarm, threshold = 0.5], i) => {
      scores[first + i] = { ...scores[first + i], [det]: { score, alarm, threshold } };
    });
  });
  return { market: { truth: { active, collusive: active.some(Boolean) } }, scores };
}

const ACTIVE = [false, false, false, false, false, false, false, false, false, true, true, false, false, true];

describe("auc", () => {
  it("is 1 for a detector that ranks every collusive tender above every honest one", () => {
    expect(auc([1, 2, 3, 4], [false, false, true, true])).toBe(1);
  });
  it("is 0 for the inverted ranking", () => {
    expect(auc([4, 3, 2, 1], [false, false, true, true])).toBe(0);
  });
  it("is 0.5 when every score is equal", () => {
    expect(auc([5, 5, 5, 5], [true, false, true, false])).toBe(0.5);
  });
  it("counts a tie as half: pairs (2,2)=0.5, (2,1)=1, (3,2)=1, (3,1)=1 give 3.5/4", () => {
    expect(auc([2, 2, 3, 1], [true, false, true, false])).toBe(0.875);
  });
  it("is null when only one class is present, or when there are no tenders", () => {
    expect(auc([1, 2, 3], [true, true, true])).toBeNull();
    expect(auc([1, 2, 3], [false, false, false])).toBeNull();
    expect(auc([], [])).toBeNull();
  });
});

describe("confusion and rates", () => {
  // scored tenders 10..14, labelled active[t-1] = T, T, F, F, T; alarms T, F, F, T, T
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("counts tenders 10 to 14: TP at 10 and 14, FN at 11, FP at 13, TN at 12", () => {
    expect(confusion(r, "full_signal_boosting")).toEqual({ tp: 2, fn: 1, fp: 1, tn: 1 });
  });
  it("gives TPR 2/3 and FPR 1/2", () => {
    expect(rates(confusion(r, "full_signal_boosting"))).toEqual({ tpr: 2 / 3, fpr: 1 / 2 });
  });
  it("lists the scored tenders in order and ignores tenders 1 to 9", () => {
    expect(scoredTenders(r)).toEqual([10, 11, 12, 13, 14]);
  });
  it("returns null rates, not 0 or NaN, when a class is missing", () => {
    expect(rates({ tp: 0, fn: 0, fp: 2, tn: 3 })).toEqual({ tpr: null, fpr: 2 / 5 });
    expect(rates({ tp: 1, fn: 1, fp: 0, tn: 0 })).toEqual({ tpr: 1 / 2, fpr: null });
  });
  it("is all zero for a run with no scored tenders", () => {
    const empty = run(ACTIVE, {});
    expect(scoredTenders(empty)).toEqual([]);
    expect(confusion(empty, "full_signal_boosting")).toEqual({ tp: 0, fn: 0, fp: 0, tn: 0 });
    expect(rates(confusion(empty, "full_signal_boosting"))).toEqual({ tpr: null, fpr: null });
    expect(rocCurve(empty, "full_signal_boosting")).toEqual({ points: [], auc: null, operating: null });
  });
});

describe("confusion up to a tender", () => {
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("counts only the scored tenders up to the playhead: tenders 10, 11, 12 are TP, FN, TN", () => {
    expect(confusion(r, "full_signal_boosting", 12)).toEqual({ tp: 1, fn: 1, fp: 0, tn: 1 });
    expect(confusion(r, "full_signal_boosting", 9)).toEqual({ tp: 0, fn: 0, fp: 0, tn: 0 });
  });
});

describe("tenderVerdicts", () => {
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("labels each scored tender caught, missed, false alarm or none, and tenders 1 to 9 none when honest", () => {
    // collusion active in tenders 10, 11 and 14; alarms at 10, 13 and 14
    expect(tenderVerdicts(r, "full_signal_boosting")).toEqual([
      ...Array(9).fill("none"),
      "caught", // 10: active, alarm
      "missed", // 11: active, no alarm
      "none", // 12: honest, quiet
      "false_alarm", // 13: honest, alarm
      "caught", // 14: active, alarm
    ]);
  });
  it("marks active tenders before the tenth as warm-up, and active tenders whose score has not arrived as pending", () => {
    const active = [true, ...Array(8).fill(false), true, false, true]; // active in tenders 1, 10 and 12
    const e = run(active, { full_signal_boosting: [[0.1, false], [0.9, true], [0.1, false]] }); // scores for 10, 11, 12
    delete e.scores[12];
    expect(tenderVerdicts(e, "full_signal_boosting")).toEqual(["warmup", ...Array(8).fill("none"), "missed", "false_alarm", "pending"]);
  });
  it("is one entry per tender of the market; a detector with no scores leaves active tenders pending and the rest none", () => {
    expect(tenderVerdicts(r, "benford")).toEqual(Array(14).fill("none").map((v, i) => (ACTIVE[i] ? "pending" : v)));
  });
});

describe("lensSummary and regulatorLabel", () => {
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("states caught tenders out of collusive ones and false alarms out of honest ones: 2 of 3 and 1 in 2", () => {
    expect(lensSummary(r, "full_signal_boosting", 14)).toBe("Full-Signal Boosting: 2 of 3 collusive tenders caught, 1 false alarm in 2 honest tenders.");
  });
  it("follows the playhead and uses singular and plural words", () => {
    expect(lensSummary(r, "full_signal_boosting", 10)).toBe("Full-Signal Boosting: 1 of 1 collusive tender caught, no honest tenders scored.");
    expect(lensSummary(r, "full_signal_boosting", 12)).toBe("Full-Signal Boosting: 1 of 2 collusive tenders caught, 0 false alarms in 1 honest tender.");
  });
  it("says the detector has not scored before the tenth tender", () => {
    expect(lensSummary(r, "full_signal_boosting", 9)).toBe("Full-Signal Boosting has not scored yet (it needs 10 tenders).");
  });
  it("says there are no collusive tenders in an honest market", () => {
    const honest = run(Array(12).fill(false), { full_signal_boosting: [[0.9, true]] });
    expect(lensSummary(honest, "full_signal_boosting", 12)).toBe("Full-Signal Boosting: no collusive tenders scored, 1 false alarm in 1 honest tender.");
  });
  it("names the stand-in and drops the credited prefix", () => {
    expect(regulatorLabel(ANY_OURS)).toBe("any of our four");
    expect(regulatorLabel("bandit_selected_boosting")).toBe("Bandit-Selected Boosting");
    expect(regulatorLabel("pub:benford")).toBe("benford");
    expect(regulatorLabel("Full-Signal Boosting")).toBe("Full-Signal Boosting");
  });
});

describe("finalVerdict", () => {
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("is the alarm after the last scored tender", () => {
    expect(finalVerdict(r, "full_signal_boosting")).toBe(true); // tender 14 alarms
    const quiet = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false]] }); // scored 13 and 14, quiet at 14
    expect(finalVerdict(quiet, "full_signal_boosting")).toBe(false);
  });
  it("is null for a regulator that never scored, and follows the any-of-four rule", () => {
    expect(finalVerdict(r, "pub:benford")).toBeNull();
    expect(finalVerdict(r, ANY_OURS)).toBe(true);
  });
});

describe("firstAlarm", () => {
  // collusion is active from tender 5 on; scores exist for tenders 10 to 14
  const from5 = [false, false, false, false, ...Array(10).fill(true)];
  it("counts tenders after the later of the cartel's start and the first scored tender: first alarm at 12 is 2 after tender 10", () => {
    const r = run(from5, { full_signal_boosting: [[0.1, false], [0.1, false], [0.9, true], [0.9, true], [0.9, true]] });
    expect(firstAlarm(r, "full_signal_boosting")).toEqual({ kind: "at", tender: 12, delay: 2 });
  });
  it("ignores alarms before the cartel began: they are false alarms, not detections", () => {
    const from12 = [...Array(11).fill(false), ...Array(3).fill(true)]; // active in tenders 12 to 14
    const r = run(from12, { full_signal_boosting: [[0.9, true], [0.1, false], [0.1, false], [0.9, true], [0.9, true]] }); // alarms at 10, 13, 14
    expect(firstAlarm(r, "full_signal_boosting")).toEqual({ kind: "at", tender: 13, delay: 1 }); // 13 - max(12, 10)
  });
  it("is zero when the regulator alarms at the first moment it could", () => {
    const r = run(from5, { full_signal_boosting: [[0.9, true], [0.9, true], [0.9, true], [0.9, true], [0.9, true]] });
    expect(firstAlarm(r, "full_signal_boosting")).toEqual({ kind: "at", tender: 10, delay: 0 });
  });
  it("says never when it stayed quiet after the cartel began, and says so when there is no cartel or no score", () => {
    const quiet = run(from5, { full_signal_boosting: [[0.1, false], [0.1, false], [0.1, false], [0.1, false], [0.1, false]] });
    expect(firstAlarm(quiet, "full_signal_boosting")).toEqual({ kind: "never" });
    const honest = run(Array(14).fill(false), { full_signal_boosting: [[0.9, true], [0.1, false], [0.1, false], [0.1, false], [0.1, false]] });
    expect(firstAlarm(honest, "full_signal_boosting")).toEqual({ kind: "no-collusion" });
    expect(firstAlarm(quiet, "pub:benford")).toEqual({ kind: "unscored" });
  });
});

describe("regulatorList", () => {
  it("lists ours, then the published ones, then the stand-in for our four", () => {
    const detectors = [
      { name: "pub:benford", ours: false },
      { name: "full_signal_boosting", ours: true },
      { name: "pub:variance_screen", ours: false },
      { name: "single_null_boosting", ours: true },
    ];
    expect(regulatorList(detectors)).toEqual(["full_signal_boosting", "single_null_boosting", "pub:benford", "pub:variance_screen", ANY_OURS]);
  });
});

describe("rocCurve", () => {
  const r = run(ACTIVE, { full_signal_boosting: [[0.9, true], [0.2, false], [0.1, false], [0.7, true], [0.8, true]] });
  it("walks from (0,0) to (1,1) with one point per distinct score", () => {
    const { points } = rocCurve(r, "full_signal_boosting");
    // collusive scores 0.9, 0.2, 0.8; honest scores 0.1, 0.7
    expect(points.map((p) => [p.fpr, p.tpr])).toEqual([
      [0, 0],
      [0, 1 / 3], // threshold 0.9
      [0, 2 / 3], // 0.8
      [1 / 2, 2 / 3], // 0.7
      [1 / 2, 1], // 0.2
      [1, 1], // 0.1
    ]);
  });
  it("has AUC 5/6: collusive 0.9, 0.2, 0.8 against honest 0.1, 0.7 win 5 of 6 pairs (only 0.2 against 0.7 loses)", () => {
    expect(rocCurve(r, "full_signal_boosting").auc).toBeCloseTo(5 / 6, 12);
  });
  it("agrees with the area under the ROC points by the trapezoid rule", () => {
    const { points, auc: area } = rocCurve(r, "full_signal_boosting");
    let sum = 0;
    for (let i = 1; i < points.length; i += 1) sum += ((points[i].fpr - points[i - 1].fpr) * (points[i].tpr + points[i - 1].tpr)) / 2;
    expect(sum).toBeCloseTo(area as number, 12);
  });
  it("marks the detector's own operating point at its alarm decisions", () => {
    expect(rocCurve(r, "full_signal_boosting").operating).toEqual({ fpr: 1 / 2, tpr: 2 / 3 });
  });
  it("has no operating point when a rate is undefined", () => {
    const onlyHonest = run([false, false, false, false, false, false, false, false, false, false, false, false], {
      full_signal_boosting: [[0.1, false], [0.2, true]],
    });
    expect(rocCurve(onlyHonest, "full_signal_boosting").auc).toBeNull();
    expect(rocCurve(onlyHonest, "full_signal_boosting").operating).toBeNull();
  });
});

describe("any of our four", () => {
  // At tender 12 the margins (score minus threshold) are -0.3, +0.2, -0.5, 0.0 and only `single_null_boosting` alarms.
  const per = {
    full_signal_boosting: [[0.5, false, 0.8]],
    single_null_boosting: [[0.9, true, 0.7]],
    logistic_dependence: [[0.1, false, 0.6]],
    bandit_selected_boosting: [[0.6, false, 0.6]],
    variance_screen: [[99, true, 0]],
  } as Parameters<typeof run>[1];
  it("takes the largest margin: 0.9 - 0.7 = 0.2 beats -0.3, -0.5 and 0.0, and ignores published detectors", () => {
    const r = reading(run(Array(12).fill(true), per).scores[12], ANY_OURS);
    expect(r?.score).toBeCloseTo(0.2, 12);
    expect(r).toMatchObject({ threshold: 0, alarm: true });
  });
  it("alarms only when one of the four alarms", () => {
    const quiet = { ...per, single_null_boosting: [[0.5, false, 0.7]] } as Parameters<typeof run>[1];
    expect(reading(run(Array(12).fill(true), quiet).scores[12], ANY_OURS)?.alarm).toBe(false);
    expect(confusion(run(Array(12).fill(true), per), ANY_OURS)).toEqual({ tp: 1, fn: 0, fp: 0, tn: 0 });
  });
  it("has no reading when none of the four is present", () => {
    const only = run(Array(12).fill(true), { variance_screen: [[99, true, 0]] });
    expect(reading(only.scores[12], ANY_OURS)).toBeUndefined();
    expect(confusion(only, ANY_OURS)).toEqual({ tp: 0, fn: 0, fp: 0, tn: 0 });
  });
});

describe("ledger across runs", () => {
  const caught = run(Array(12).fill(true), { full_signal_boosting: [[0.9, true]], single_null_boosting: [[0.1, false]] });
  const missed = run(Array(12).fill(true), { full_signal_boosting: [[0.2, false]], single_null_boosting: [[0.1, false]] });
  const quiet = run(Array(12).fill(false), { full_signal_boosting: [[0.2, false]], single_null_boosting: [[0.1, false]] });
  const falseAlarm = run(Array(12).fill(false), { full_signal_boosting: [[0.9, true]], single_null_boosting: [[0.1, false]] });

  it("records the market-level truth and the alarm after the last tender", () => {
    expect(runRecord(caught)).toEqual({ collusive: true, alarmed: { full_signal_boosting: true, single_null_boosting: false } });
    expect(runRecord(quiet).collusive).toBe(false);
  });
  it("counts collusive runs alarmed and honest runs alarmed", () => {
    const rows = [caught, caught, missed, quiet, quiet, quiet, falseAlarm].map(runRecord);
    expect(ledgerRates(rows, "full_signal_boosting")).toEqual({ collusiveRuns: 3, alarmedCollusive: 2, honestRuns: 4, alarmedHonest: 1, tpr: 2 / 3, fpr: 1 / 4 });
    expect(ledgerRates(rows, "single_null_boosting")).toMatchObject({ alarmedCollusive: 0, alarmedHonest: 0, tpr: 0, fpr: 0 });
  });
  it("skips a run in which the detector never scored", () => {
    expect(ledgerRates([runRecord(run(Array(5).fill(true), {})), runRecord(caught)], "full_signal_boosting")).toMatchObject({ collusiveRuns: 1, tpr: 1 });
  });
  it("applies the any-of-four rule to the final alarms", () => {
    const rows = [runRecord(missed), runRecord(run(Array(12).fill(true), { logistic_dependence: [[0.9, true]] }))];
    expect(ledgerRates(rows, ANY_OURS)).toMatchObject({ collusiveRuns: 2, alarmedCollusive: 1, tpr: 1 / 2 });
  });
  it("gives null rates when a class has no runs", () => {
    expect(ledgerRates([runRecord(caught)], "full_signal_boosting")).toMatchObject({ tpr: 1, fpr: null, honestRuns: 0 });
  });
});
