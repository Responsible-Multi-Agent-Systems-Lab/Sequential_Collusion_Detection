import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import RocTab from "./RocTab";
import { META, makeRun } from "./test/fixtures";

// Collusion is active in every tender except 1, 6, 11, 16, 21: of the 16 scored tenders (10 to 25) 13 are collusive and 3 honest.
// full_signal_boosting scores 0.9 in tenders 10 to 24 and 0.1 in tender 25; every other detector scores a constant 0.1.
// For full_signal_boosting 12 of the 13 collusive tenders tie with the 3 honest ones at 0.9 (half a point each) and one loses:
// AUC = (12 * 3 * 0.5) / (13 * 3) = 18 / 39 = 0.462. A constant detector has AUC 0.500.
const RUN = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] });

// The ROC chart is 340 units square on a 340 px box; the plot is 280 units square starting at (40, 10).
const sized = (container: HTMLElement) => {
  const svg = container.querySelector("svg.roc") as SVGSVGElement;
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 340, height: 340, right: 340, bottom: 340, x: 0, y: 0, toJSON: () => ({}) });
  return svg;
};
const curves = (container: HTMLElement) => [...container.querySelectorAll("polyline.roc")].map((p) => p.getAttribute("data-detector"));

describe("RocTab", () => {
  it("draws the curves of our four to begin with, and the chance diagonal", () => {
    const { container } = render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    expect(curves(container)).toEqual(["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting"]);
    expect(container.querySelector("line.chance")).not.toBeNull();
  });

  it("has a legend you can toggle, with each regulator's AUC for this run", () => {
    const { container } = render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    const legend = screen.getByRole("list", { name: "Regulators on the chart" });
    expect(within(legend).getAllByRole("checkbox")).toHaveLength(7);
    const item = (name: string) => within(legend).getByRole("checkbox", { name: new RegExp(`^${name}`) });
    expect(item("Full-Signal Boosting")).toBeChecked();
    expect(item("benford")).not.toBeChecked();
    expect(within(legend).getByText("AUC 0.462", { selector: "[data-detector='full_signal_boosting'] *" })).toBeInTheDocument();
    expect(within(legend).getByText("AUC 0.500", { selector: "[data-detector='single_null_boosting'] *" })).toBeInTheDocument();
    fireEvent.click(item("benford"));
    expect(curves(container)).toContain("pub:benford");
    fireEvent.click(item("Full-Signal Boosting"));
    expect(curves(container)).not.toContain("full_signal_boosting");
  });

  it("marks where each regulator sits at its own alarm line: for full_signal_boosting it alarms in 12 of 13 collusive and 3 of 3 honest tenders", () => {
    const { container } = render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    const op = container.querySelector("circle.op[data-detector='full_signal_boosting']")!;
    expect(Number(op.getAttribute("cx"))).toBeCloseTo(40 + 1 * 280, 6);
    expect(Number(op.getAttribute("cy"))).toBeCloseTo(10 + (1 - 12 / 13) * 280, 6);
  });

  it("reads out the threshold, TPR and FPR of a point, moving along the curve with the arrow keys", () => {
    render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    const chart = screen.getByRole("group", { name: /ROC chart/ });
    expect(screen.getByText(/Move the pointer over a curve/)).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(screen.getByText("Full-Signal Boosting: above every score, so nothing alarms. TPR 0.00 (0 of 13), FPR 0.00 (0 of 3).")).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    expect(screen.getByText("Full-Signal Boosting: score at least 0.900. TPR 0.92 (12 of 13), FPR 1.00 (3 of 3).")).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "ArrowRight" });
    fireEvent.keyDown(chart, { key: "ArrowRight" }); // stays on the last point
    expect(screen.getByText("Full-Signal Boosting: score at least 0.100. TPR 1.00 (13 of 13), FPR 1.00 (3 of 3).")).toBeInTheDocument();
    fireEvent.keyDown(chart, { key: "Home" });
    expect(screen.getByText(/above every score/)).toBeInTheDocument();
  });

  it("reads out the point nearest the pointer", () => {
    const { container } = render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    const svg = sized(container);
    // the point at FPR 1, TPR 12/13 is at x = 320, y = 10 + (1 - 12/13) * 280 = 31.5
    fireEvent.mouseMove(svg, { clientX: 320, clientY: 32 });
    expect(screen.getByText("Full-Signal Boosting: score at least 0.900. TPR 0.92 (12 of 13), FPR 1.00 (3 of 3).")).toBeInTheDocument();
  });

  it("states that the curves are tender level, inside one run, and how few tenders there are", () => {
    render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    expect(screen.getByText("Each point is one scored tender inside one run, and a run has few of them, so these curves are rough: 13 collusive and 3 honest scored tenders.")).toBeInTheDocument();
  });

  it("warns that a cartel that goes quiet can push a run's AUC below 0.5", () => {
    render(<RocTab run={RUN} detectors={META.detectors} regulator="full_signal_boosting" />);
    expect(screen.getByText("An AUC below 0.5 can happen here: the score after t tenders counts everything up to t, so a cartel that goes quiet leaves high scores on the honest tenders that follow.")).toBeInTheDocument();
  });

  it("says there is no curve, and why, when the run has only one kind of tender", () => {
    const honest = makeRun({ n: 25, collusive: false, earlyAlarms: ["full_signal_boosting"] });
    const { container } = render(<RocTab run={honest} detectors={META.detectors} regulator="full_signal_boosting" />);
    expect(screen.getByText("This run has no collusive scored tenders, so there is no ROC curve.")).toBeInTheDocument();
    expect(container.querySelectorAll("polyline.roc")).toHaveLength(0);
    expect(screen.getAllByText("AUC n/a: one class")).toHaveLength(7);
    const all = makeRun({ n: 25 });
    all.market = { ...all.market, truth: { ...all.market.truth, active: all.market.truth.active.map(() => true) } };
    render(<RocTab run={all} detectors={META.detectors} regulator="full_signal_boosting" />);
    expect(screen.getByText("This run has no honest scored tenders, so there is no ROC curve.")).toBeInTheDocument();
  });
});
