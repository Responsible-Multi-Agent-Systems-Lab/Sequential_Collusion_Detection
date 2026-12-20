import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import ResultsDialog from "./ResultsDialog";
import { META, makeRun } from "./test/fixtures";
import type { Run } from "./types";

// Collusion is active in every tender except 1, 6, 11, 16 and 21, so of the 16 scored tenders (10 to 25) 13 are collusive and 3 are
// honest (11, 16, 21). full_signal_boosting alarms from tender 10 to 24 and is quiet at 25: it catches 12 of the 13, and alarms in all 3 honest ones.
const RUN = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] });

function open(over: Partial<Parameters<typeof ResultsDialog>[0]> = {}, run: Run = RUN) {
  const fns = { onRegulator: vi.fn(), onAutoOpen: vi.fn(), onShow: vi.fn(), onClose: vi.fn() };
  render(<ResultsDialog run={run} detectors={META.detectors} regulator="full_signal_boosting" autoOpen sim={null} real={undefined} ledger={[]} {...fns} {...over} />);
  return fns;
}
const rowOf = (name: string) => screen.getByRole("button", { name }).closest("tr") as HTMLElement;
const cells = (name: string) => within(rowOf(name)).getAllByRole("cell").map((c) => c.textContent);

describe("ResultsDialog", () => {
  it("is a dialog named Run results, holds focus, and says which run it is about", () => {
    open();
    const dialog = screen.getByRole("dialog", { name: "Run results" });
    expect(dialog).toHaveFocus();
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(within(dialog).getByText("run #1 - cover bidding - seed 7")).toBeInTheDocument();
  });

  it("has three tabs, starting with what each regulator caught and missed in this run", () => {
    open();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Caught and missed (this run)", "ROC and AUC (this run)", "Across runs"]);
    expect(screen.getByRole("tab", { name: "Caught and missed (this run)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel", { name: "Caught and missed (this run)" })).toBeVisible();
  });

  it("shows the ROC curves of this run on the second tab and the session's runs on the third", () => {
    open();
    fireEvent.click(screen.getByRole("tab", { name: "ROC and AUC (this run)" }));
    expect(screen.getByRole("tabpanel", { name: "ROC and AUC (this run)" })).toBeVisible();
    expect(screen.getByRole("group", { name: /ROC chart/ })).toBeVisible();
    fireEvent.click(screen.getByRole("tab", { name: "Across runs" }));
    expect(screen.getByText("No simulated run has finished yet this session.")).toBeVisible();
  });

  it("keeps Tab inside the visible tab, not in the panels that are hidden", () => {
    open();
    fireEvent.click(screen.getByRole("tab", { name: "Across runs" }));
    const last = screen.getByRole("button", { name: "Show on the desk" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Close (Esc)" })).toHaveFocus();
  });

  it("says how many tenders were scored and what that leaves out", () => {
    open();
    expect(screen.getByText("16 of 25 tenders were scored (detectors start at tender 10): collusion was active in 13 of them and not in 3.")).toBeInTheDocument();
    expect(screen.getByText(/Cases from one run are not independent/)).toBeInTheDocument();
  });

  it("has a row for each regulator: ours, the published ones without their prefix, and the stand-in for our four", () => {
    open();
    expect(screen.getAllByRole("rowheader").map((h) => h.textContent)).toEqual(["Full-Signal Boosting", "Single-Null Boosting", "Logistic Dependence", "Bandit-Selected Boosting", "variance_screen", "benford", "any of our four"]);
  });

  it("counts caught, missed, false alarms and quiet honest tenders, and the rates out of the tenders they are out of", () => {
    open();
    // columns: TP, FN, FP, TN, TPR, FPR, at the end, first alarm
    expect(cells("Full-Signal Boosting").slice(0, 6)).toEqual(["12", "1", "3", "0", "12 of 13 (92%)", "3 of 3 (100%)"]);
    expect(cells("Single-Null Boosting").slice(0, 6)).toEqual(["0", "13", "0", "3", "0 of 13 (0%)", "0 of 3 (0%)"]);
    expect(cells("benford").slice(0, 6)).toEqual(["0", "13", "0", "3", "0 of 13 (0%)", "0 of 3 (0%)"]);
    expect(cells("any of our four").slice(0, 6)).toEqual(["12", "1", "3", "0", "12 of 13 (92%)", "3 of 3 (100%)"]);
  });

  it("says whether each regulator alarms at the end and when it first alarmed, in tenders after it could", () => {
    // collusion starts at tender 2, so the first moment to detect it is tender 10, the first scored tender
    open();
    expect(cells("Full-Signal Boosting").slice(6)).toEqual(["quiet", "tender 10, +0"]); // alarms from tender 10 to 24, quiet at 25
    expect(cells("Single-Null Boosting").slice(6)).toEqual(["quiet", "never"]);
    expect(cells("any of our four").slice(6)).toEqual(["quiet", "tender 10, +0"]);
  });

  it("writes ALARM, in words, for a regulator that is still alarming at the last tender", () => {
    open({}, makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"], finalAlarms: ["full_signal_boosting"] }));
    expect(cells("Full-Signal Boosting")[6]).toBe("ALARM");
    expect(cells("Single-Null Boosting")[6]).toBe("quiet");
  });

  it("says there was no collusion to detect in an honest market", () => {
    open({}, makeRun({ n: 25, collusive: false, earlyAlarms: ["full_signal_boosting"] }));
    expect(cells("Full-Signal Boosting").slice(6)).toEqual(["quiet", "no collusion"]);
  });

  it("explains the two columns and what +N counts", () => {
    open();
    expect(screen.getByText(/At the end: whether the regulator alarms after the last tender/)).toBeInTheDocument();
    expect(screen.getByText(/\+N counts tenders after the later of the cartel's start and tender 10/)).toBeInTheDocument();
  });

  it("draws a bar for each rate, as long as the rate", () => {
    open();
    const bars = [...rowOf("Full-Signal Boosting").querySelectorAll("svg.rbar rect.fill")].map((r) => Number(r.getAttribute("width")));
    expect(bars[0]).toBeCloseTo((12 / 13) * 100, 6);
    expect(bars[1]).toBeCloseTo(100, 6);
  });

  it("says there is nothing to catch, not 0, when the run has no collusive tenders", () => {
    open({}, makeRun({ n: 25, collusive: false, earlyAlarms: ["full_signal_boosting"] }));
    // 16 honest scored tenders; full_signal_boosting alarms in 15 of them
    expect(cells("Full-Signal Boosting").slice(0, 6)).toEqual(["0", "0", "15", "1", "no collusive tenders", "15 of 16 (94%)"]);
  });

  it("says there are no honest tenders to alarm on when every scored tender is collusive", () => {
    const all = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] });
    all.market = { ...all.market, truth: { ...all.market.truth, active: all.market.truth.active.map(() => true) } };
    open({}, all);
    expect(cells("Full-Signal Boosting").slice(0, 6)).toEqual(["15", "1", "0", "0", "15 of 16 (94%)", "no honest tenders"]);
  });

  it("marks the regulator the lens is judging, and lets the viewer pick another", () => {
    const f = open({ regulator: "single_null_boosting" });
    expect(rowOf("Single-Null Boosting")).toHaveAttribute("aria-current", "true");
    expect(rowOf("Full-Signal Boosting")).not.toHaveAttribute("aria-current");
    fireEvent.click(screen.getByRole("button", { name: "benford" }));
    expect(f.onRegulator).toHaveBeenCalledWith("pub:benford");
  });

  it("closes with the Close button, Escape, or a click outside, and not with a click inside", () => {
    const f = open();
    const dialog = screen.getByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close (Esc)" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    fireEvent.mouseDown(dialog);
    expect(f.onClose).toHaveBeenCalledTimes(2);
    fireEvent.mouseDown(dialog.parentElement as HTMLElement);
    expect(f.onClose).toHaveBeenCalledTimes(3);
  });

  it("puts the chosen regulator on the desk", () => {
    const f = open();
    fireEvent.click(screen.getByRole("button", { name: "Show on the desk" }));
    expect(f.onShow).toHaveBeenCalled();
  });

  it("offers to stop opening after each run, and says what is set", () => {
    const f = open({ autoOpen: true });
    const box = screen.getByRole("checkbox", { name: "Open after each run" });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(f.onAutoOpen).toHaveBeenCalledWith(false);
  });

  it("keeps the shortcuts of the desk behind it from firing, and keeps Tab inside", () => {
    open();
    const dialog = screen.getByRole("dialog");
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    fireEvent.keyDown(dialog, { key: "r" });
    window.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
    const last = screen.getByRole("button", { name: "Show on the desk" });
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Close (Esc)" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("button", { name: "Close (Esc)" }), { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
  });
});
