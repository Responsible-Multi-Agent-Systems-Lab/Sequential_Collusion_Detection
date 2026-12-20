import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AcrossTab from "./AcrossTab";
import type { LedgerEntry } from "./metrics";
import { META, makeRun } from "./test/fixtures";

// Five finished runs: three collusive, two honest. full_signal_boosting alarmed at the end of two collusive runs and one honest run;
// single_null_boosting never alarmed.
const rec = (collusive: boolean, full: boolean): LedgerEntry["record"] => ({ collusive, alarmed: { full_signal_boosting: full, single_null_boosting: false } });
const LEDGER: LedgerEntry[] = [rec(true, true), rec(true, true), rec(true, false), rec(false, true), rec(false, false)].map((record, i) => ({ id: i + 1, record }));
const RUN = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] }); // per-run AUC: full_signal_boosting 18/39 = 0.462, a constant detector 0.500
const SIM = { full_signal_boosting: 0.862 };
const REAL = { "full_signal_boosting|italy": 0.473, "full_signal_boosting|japan": 0.539 };

function open(over: Partial<Parameters<typeof AcrossTab>[0]> = {}) {
  return render(<AcrossTab run={RUN} detectors={META.detectors} ledger={LEDGER} sim={SIM} real={REAL} {...over} />);
}
const row = (name: string) => screen.getByRole("rowheader", { name }).closest("tr") as HTMLElement;
const cells = (name: string) => within(row(name)).getAllByRole("cell").map((c) => c.textContent);

describe("AcrossTab ledger", () => {
  it("counts the runs this session and says that real windows are left out, and why", () => {
    open();
    expect(screen.getByText("5 simulated runs this session: 3 with collusion, 2 without.")).toBeInTheDocument();
    expect(screen.getByText(/Real windows are not counted: their labels are the source's, and the alarm thresholds do not carry over to real tenders\./)).toBeInTheDocument();
  });

  it("gives each regulator's market-level verdicts: collusive runs alarmed and honest runs alarmed, out of the runs it scored", () => {
    open();
    // columns: collusive runs alarmed, honest runs alarmed
    expect(cells("Full-Signal Boosting")).toEqual(["2 of 3 (67%)", "1 of 2 (50%)"]);
    expect(cells("Single-Null Boosting")).toEqual(["0 of 3 (0%)", "0 of 2 (0%)"]);
    expect(cells("any of our four")).toEqual(["2 of 3 (67%)", "1 of 2 (50%)"]);
  });

  it("says a regulator has no runs when it never scored one", () => {
    open();
    expect(cells("benford")).toEqual(["no collusive runs", "no honest runs"]);
  });

  it("uses the singular for one run, and says so when no simulated run has finished", () => {
    const { unmount } = open({ ledger: LEDGER.slice(0, 1) });
    expect(screen.getByText("1 simulated run this session: 1 with collusion, 0 without.")).toBeInTheDocument();
    unmount();
    open({ ledger: [] });
    expect(screen.getByText("No simulated run has finished yet this session.")).toBeInTheDocument();
  });
});

describe("AcrossTab AUC comparison", () => {
  const bar = (container: HTMLElement, series: string, detector: string) => container.querySelector(`rect.bar[data-series='${series}'][data-detector='${detector}']`);

  it("draws the logged simulated AUC and each country's logged real AUC as bars from 0, as long as the AUC: 300 units is AUC 1", () => {
    const { container } = open();
    expect(Number(bar(container, "sim", "full_signal_boosting")!.getAttribute("width"))).toBeCloseTo(0.862 * 300, 6);
    expect(Number(bar(container, "italy", "full_signal_boosting")!.getAttribute("width"))).toBeCloseTo(0.473 * 300, 6);
    expect(Number(bar(container, "japan", "full_signal_boosting")!.getAttribute("width"))).toBeCloseTo(0.539 * 300, 6);
    expect(bar(container, "brazil", "full_signal_boosting")).toBeNull(); // not logged: no bar, not a bar of zero
    expect(bar(container, "sim", "single_null_boosting")).toBeNull();
  });

  it("marks this run's own AUC where it is defined, and nowhere when the run has one kind of tender only", () => {
    const { container, unmount } = open();
    const ring = (name: string) => container.querySelector(`circle.runauc[data-detector='${name}']`);
    expect(Number(ring("full_signal_boosting")!.getAttribute("cx"))).toBeCloseTo(168 + (18 / 39) * 300, 6);
    expect(Number(ring("single_null_boosting")!.getAttribute("cx"))).toBeCloseTo(168 + 0.5 * 300, 6);
    unmount();
    const { container: c2 } = open({ run: makeRun({ n: 25, collusive: false }) });
    expect(c2.querySelectorAll("circle.runauc")).toHaveLength(0);
  });

  it("labels each series and says the three AUCs are different quantities", () => {
    open();
    const legend = screen.getByRole("list", { name: "Series" });
    expect(within(legend).getAllByRole("listitem").map((i) => i.textContent)).toEqual([
      "Simulated macro AUC (logged)",
      "Italy, real tenders (logged)",
      "Brazil, real tenders (logged)",
      "Japan, real tenders (logged)",
      "This run, tender level",
    ]);
    expect(screen.getByText(/different quantities/)).toBeInTheDocument();
  });

  it("draws the chance line at AUC 0.5 and no bars when nothing was logged", () => {
    const { container } = open({ sim: null, real: undefined });
    expect(container.querySelectorAll("rect.bar")).toHaveLength(0);
    expect(Number(container.querySelector("line.chance")!.getAttribute("x1"))).toBeCloseTo(168 + 0.5 * 300, 6);
  });

  it("follows the logged numbers", () => {
    const { container, rerender } = open({ sim: { full_signal_boosting: 0.7 } });
    expect(Number(bar(container, "sim", "full_signal_boosting")!.getAttribute("width"))).toBeCloseTo(210, 6);
    rerender(<AcrossTab run={RUN} detectors={META.detectors} ledger={LEDGER} sim={{ full_signal_boosting: 0.4 }} real={REAL} />);
    expect(Number(bar(container, "sim", "full_signal_boosting")!.getAttribute("width"))).toBeCloseTo(120, 6);
  });
});
