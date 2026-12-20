import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import Bench, { dialScale, meterPosition, needleAngle } from "./Bench";
import { META, makeRun, makeScores } from "./test/fixtures";

describe("dialScale and needleAngle", () => {
  it("uses the biggest deviation seen so far, with a floor", () => {
    const run = makeRun({ withScores: false });
    run.scores = { 10: makeScores([], 0.4), 11: makeScores(["full_signal_boosting"]) }; // deviations 0.1 and 0.4
    expect(dialScale(run, "full_signal_boosting")).toBeCloseTo(0.4);
    const none = makeRun({ withScores: false });
    expect(dialScale(none, "full_signal_boosting")).toBe(0.05);
  });

  it("points straight up at the threshold, right above it, left below it, and saturates", () => {
    const at = { score: 0.5, threshold: 0.5, alarm: false };
    expect(needleAngle(at, 0.2)).toBe(0);
    expect(needleAngle({ ...at, score: 0.6 }, 0.2)).toBeCloseTo(34);
    expect(needleAngle({ ...at, score: 0.3 }, 0.2)).toBeCloseTo(-68);
    expect(needleAngle({ ...at, score: 9 }, 0.2)).toBe(68);
  });
});

describe("meterPosition", () => {
  it("sits at the centre on the alarm line, moves 46 units at full deviation, and saturates", () => {
    const at = { score: 0.5, threshold: 0.5, alarm: false };
    expect(meterPosition(at, 0.2)).toBe(50);
    expect(meterPosition({ ...at, score: 0.6 }, 0.2)).toBeCloseTo(73);
    expect(meterPosition({ ...at, score: 0.3 }, 0.2)).toBeCloseTo(4);
    expect(meterPosition({ ...at, score: 9 }, 0.2)).toBe(96);
  });
});

function renderBench(t: number, run = makeRun({ finalAlarms: ["full_signal_boosting"] }), ghost = null as ReturnType<typeof makeRun> | null) {
  const onOpen = vi.fn();
  render(<Bench run={run} detectors={META.detectors} t={t} ghost={ghost} onOpen={onOpen} />);
  return { onOpen, dial: (name: string) => screen.getByRole("button", { name: new RegExp(`^${name.replace("pub:", "")}:`) }) };
}

describe("Bench", () => {
  it("shows every detector, ours first and published ones labelled as credited", () => {
    renderBench(25);
    expect(screen.getByText(/Our detectors/)).toBeInTheDocument();
    expect(screen.getByText(/Published methods/)).toBeInTheDocument();
    expect(screen.getByText(/our re-implementations, credited/)).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(META.detectors.length);
  });

  it("warms up before the tenth tender and says how far along it is", () => {
    const { dial } = renderBench(6);
    expect(dial("Full-Signal Boosting")).toHaveClass("warming");
    expect(within(dial("Full-Signal Boosting")).getByText("warming up 6/10")).toBeInTheDocument();
    expect(screen.queryByText("ALARM")).not.toBeInTheDocument();
  });

  it("reads until the score for this tender arrives, and says what the last score was", () => {
    const run = makeRun({ withScores: false });
    run.scores = { 10: makeScores([]) };
    const { dial } = renderBench(12, run);
    expect(dial("Full-Signal Boosting")).toHaveClass("reading");
    expect(within(dial("Full-Signal Boosting")).getByText("reading...")).toBeInTheDocument();
    expect(within(dial("Full-Signal Boosting")).getByText("last: tender 10")).toBeInTheDocument();
  });

  it("shows the real score, threshold and server time once scored, and stamps ALARM only for alarming detectors", () => {
    const { dial } = renderBench(25);
    const d = dial("Full-Signal Boosting");
    expect(d).toHaveClass("alarm");
    expect(within(d).getByText("0.900 / 0.500")).toBeInTheDocument();
    expect(within(d).getByText("scored in 125 ms")).toBeInTheDocument();
    expect(within(d).getByText("ALARM")).toBeInTheDocument();
    expect(within(dial("Single-Null Boosting")).queryByText("ALARM")).not.toBeInTheDocument();
    expect(within(dial("Single-Null Boosting")).getByText("0.100 / 0.500")).toBeInTheDocument();
  });

  it("shows each published method as a one-line meter with its alarm in words, not a dial", () => {
    const { dial } = renderBench(25, makeRun({ finalAlarms: ["pub:benford"] }));
    const b = dial("pub:benford");
    expect(b).toHaveClass("small");
    expect(b.querySelector(".needle")).toBeNull();
    expect(b.querySelector(".marker")).not.toBeNull();
    expect(within(b).getByText("ALARM")).toBeInTheDocument();
    expect(dial("pub:variance_screen").querySelector(".marker")).not.toBeNull();
    expect(within(dial("pub:variance_screen")).queryByText("ALARM")).not.toBeInTheDocument();
  });

  it("draws no marker on a meter that is still warming up", () => {
    const { dial } = renderBench(6);
    expect(dial("pub:benford").querySelector(".marker")).toBeNull();
    expect(within(dial("pub:benford")).getByText("warming up 6/10")).toBeInTheDocument();
  });

  it("draws a ghost needle from the other run and opens the detector on click", () => {
    const ghost = makeRun({ id: 2, finalAlarms: [] });
    const { dial, onOpen } = renderBench(25, makeRun({ finalAlarms: [] }), ghost);
    expect(dial("Full-Signal Boosting").querySelector(".ghost")).not.toBeNull();
    fireEvent.click(dial("pub:benford"));
    expect(onOpen).toHaveBeenCalledWith("pub:benford");
  });

  it("reports a failed stream", () => {
    const run = { ...makeRun(), error: "connection lost" };
    renderBench(25, run);
    expect(screen.getByText(/scoring stream failed: connection lost/)).toBeInTheDocument();
  });
});
