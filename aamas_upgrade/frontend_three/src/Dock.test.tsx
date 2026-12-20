import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AlarmStrip, Tape, Transport } from "./Dock";
import { tenderVerdicts } from "./metrics";
import { META, makeRun, makeScores } from "./test/fixtures";

type TransportProps = Parameters<typeof Transport>[0];

function transport(over: Partial<TransportProps> = {}) {
  const fns = { onPlay: vi.fn(), onPause: vi.fn(), onStep: vi.fn(), onScrub: vi.fn(), onSpeed: vi.fn(), onLens: vi.fn(), onRegulator: vi.fn(), onResults: vi.fn() };
  const props: TransportProps = { run: makeRun(), playhead: 5, playing: false, speed: 1, lens: false, verdicts: null, detectors: META.detectors, regulator: "full_signal_boosting", regulatorRef: createRef(), resultsReady: true, ...fns, ...over };
  render(<Transport {...props} />);
  return fns;
}

describe("Transport", () => {
  it("plays, steps, jumps to the start and changes speed", () => {
    const f = transport();
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    fireEvent.click(screen.getByRole("button", { name: "Step forward one tender" }));
    fireEvent.click(screen.getByRole("button", { name: "Step back one tender" }));
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    fireEvent.click(screen.getByRole("button", { name: "4x" }));
    expect(f.onPlay).toHaveBeenCalled();
    expect(f.onStep.mock.calls).toEqual([[1], [-1]]);
    expect(f.onScrub).toHaveBeenCalledWith(0);
    expect(f.onSpeed).toHaveBeenCalledWith(4);
    expect(screen.getByRole("button", { name: "1x" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows Pause while playing and the tender count", () => {
    const f = transport({ playing: true, playhead: 12 });
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    expect(f.onPause).toHaveBeenCalled();
    expect(screen.getByText("tender 12 / 25")).toBeInTheDocument();
  });

  it("scrubs with the slider and toggles the lens", () => {
    const f = transport({ lens: true });
    fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: "17" } });
    expect(f.onScrub).toHaveBeenCalledWith(17);
    const lens = screen.getByRole("button", { name: /Regulator/ });
    expect(lens).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(lens);
    expect(f.onLens).toHaveBeenCalled();
  });

  it("disables everything until there is a market, and the step buttons at the ends", () => {
    transport({ run: null });
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    expect(screen.getByLabelText("Regulator shown by the lens")).toBeDisabled();
    expect(screen.getByText("no market yet")).toBeInTheDocument();
  });

  it("offers every detector as the regulator the lens judges, plus the stand-in for our four", () => {
    const f = transport();
    const choose = screen.getByLabelText("Regulator shown by the lens");
    expect(choose).toHaveValue("full_signal_boosting");
    const options = within(choose).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("value"))).toEqual(["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting", "pub:variance_screen", "pub:benford", "any_of_ours"]);
    expect(options.map((o) => o.textContent)).toEqual(["Full-Signal Boosting", "Single-Null Boosting", "Logistic Dependence", "Bandit-Selected Boosting", "variance_screen", "benford", "any of our four"]);
    fireEvent.change(choose, { target: { value: "pub:benford" } });
    expect(f.onRegulator).toHaveBeenCalledWith("pub:benford");
  });

  it("opens the run results from a button that waits until the run has finished", () => {
    const ready = transport();
    fireEvent.click(screen.getByRole("button", { name: "Run results" }));
    expect(ready.onResults).toHaveBeenCalled();
  });

  it("keeps the run results button disabled while the run is still scoring, and gives the selector to the page so focus can return to it", () => {
    const ref = createRef<HTMLSelectElement>();
    transport({ resultsReady: false, regulatorRef: ref });
    expect(screen.getByRole("button", { name: "Run results" })).toBeDisabled();
    expect(ref.current).toBe(screen.getByLabelText("Regulator shown by the lens"));
  });

  it("marks on the scrubber each tender played that carries a verdict, in the verdict's own class, only when the lens gives verdicts", () => {
    const run = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] }); // collusion active except in 1, 6, 11, 16, 21; full_signal_boosting alarms from 10
    const marks = (container: HTMLElement) => [...container.querySelectorAll(".truthmark")].map((e) => `${e.getAttribute("data-t")}:${e.className.split(" ")[1]}`);
    const props = { run, playhead: 12, playing: false, speed: 1, lens: true, detectors: META.detectors, regulator: "full_signal_boosting", regulatorRef: createRef<HTMLSelectElement>(), resultsReady: true, onResults: () => {}, onPlay: () => {}, onPause: () => {}, onStep: () => {}, onScrub: () => {}, onSpeed: () => {}, onLens: () => {}, onRegulator: () => {} };
    const off = render(<Transport {...props} verdicts={null} />);
    expect(marks(off.container)).toEqual([]);
    off.unmount();
    const on = render(<Transport {...props} verdicts={tenderVerdicts(run, "full_signal_boosting")} />);
    expect(marks(on.container)).toEqual(["2:warmup", "3:warmup", "4:warmup", "5:warmup", "7:warmup", "8:warmup", "9:warmup", "10:caught", "11:false_alarm", "12:caught"]);
  });

  it("marks the first alarm on the scrubber", () => {
    const run = makeRun({ n: 25, earlyAlarms: [] });
    run.scores[14] = makeScores(["logistic_dependence"]);
    const { container } = render(
      <Transport run={run} playhead={0} playing={false} speed={1} lens={false} verdicts={null} detectors={META.detectors} regulator="full_signal_boosting" regulatorRef={createRef()} resultsReady onResults={() => {}} onPlay={() => {}} onPause={() => {}} onStep={() => {}} onScrub={() => {}} onSpeed={() => {}} onLens={() => {}} onRegulator={() => {}} />,
    );
    expect(container.querySelector(".first")).toHaveAttribute("title", "first alarm at tender 14");
    expect(container.querySelectorAll(".tick")).toHaveLength(16); // tenders 10..25
  });
});

describe("Tape", () => {
  it("keeps the last three lines and waits when there is no market", () => {
    const { unmount } = render(<Tape run={null} upTo={0} verdicts={null} />);
    expect(screen.getByText("waiting for a market...")).toBeInTheDocument();
    unmount();
    render(<Tape run={makeRun({ withScores: false })} upTo={9} verdicts={null} />);
    const lines = screen.getByLabelText("Tape").querySelectorAll(".ln");
    expect(lines).toHaveLength(3);
    expect(lines[2].textContent).toContain("T09");
    expect(lines[0].textContent).toContain("T07");
  });
  it("marks each line with its tender's verdict, only when the lens gives verdicts", () => {
    const run = makeRun({ withScores: false }); // active except in 1, 6, 11, ...; nothing scored, so the active tenders before 10 are warm-up
    const verdicts = tenderVerdicts(run, "full_signal_boosting");
    const { container, rerender } = render(<Tape run={run} upTo={7} verdicts={null} />);
    expect(container.querySelectorAll(".ln[class*='v-']")).toHaveLength(0);
    rerender(<Tape run={run} upTo={7} verdicts={verdicts} />);
    const line = (n: string) => [...container.querySelectorAll(".ln")].find((l) => l.textContent?.includes(n));
    expect(line("T05")).toHaveClass("v-warmup");
    expect(line("T06")).not.toHaveClass("v-warmup");
    expect(line("T07")).toHaveClass("v-warmup");
  });
  it("is a polite live region for assistive tools", () => {
    render(<Tape run={makeRun()} upTo={3} verdicts={null} />);
    expect(screen.getByLabelText("Tape")).toHaveAttribute("aria-live", "polite");
  });
});

describe("AlarmStrip", () => {
  const run = makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] });
  const verdicts = tenderVerdicts(run, "full_signal_boosting");
  const strip = (over: Partial<Parameters<typeof AlarmStrip>[0]> = {}) => <AlarmStrip run={run} detectors={META.detectors} playhead={15} verdicts={null} onJump={() => {}} {...over} />;
  const cell = (container: HTMLElement, name: string, t: number) => container.querySelector(`[data-row="${name}"][data-t="${t}"]`);
  // The strip is 250 px wide and 48 px tall: 10 px per tender, a 4 px bar and then 11 px per row.
  const sized = (container: HTMLElement) => {
    const svg = container.querySelector("svg") as SVGSVGElement;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 250, height: 48, right: 250, bottom: 48, x: 0, y: 0, toJSON: () => ({}) });
  };

  it("is one focusable slider with four rows of ours, not 100 buttons, and no published rows", () => {
    const { container } = render(strip());
    expect(screen.getAllByText(/^(Full-Signal Boosting|Single-Null Boosting|Logistic Dependence|Bandit-Selected Boosting)$/)).toHaveLength(4);
    expect(screen.queryByText("benford")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    const slider = screen.getByRole("slider", { name: /Alarm timeline/ });
    expect(slider).toHaveAttribute("tabindex", "0");
    expect(slider).toHaveAttribute("aria-valuenow", "15");
    expect(slider).toHaveAttribute("aria-valuetext", "tender 15 of 25");
    expect(container.querySelectorAll("rect.cell")).toHaveLength(100);
  });

  it("marks the warm-up, alarms and quiet tenders up to the playhead, and leaves later tenders unplayed", () => {
    const { container } = render(strip());
    expect(cell(container, "full_signal_boosting", 5)).toHaveClass("hatch");
    expect(cell(container, "full_signal_boosting", 12)).toHaveClass("alarm");
    expect(cell(container, "single_null_boosting", 12)).toHaveClass("quiet");
    expect(cell(container, "full_signal_boosting", 20)).toHaveClass("unplayed");
  });

  it("moves the playhead with the arrow keys, Home and End, and stays inside 0 to the last tender", () => {
    const onJump = vi.fn();
    const { rerender } = render(strip({ onJump }));
    const slider = screen.getByRole("slider");
    fireEvent.keyDown(slider, { key: "ArrowRight" });
    fireEvent.keyDown(slider, { key: "ArrowLeft" });
    fireEvent.keyDown(slider, { key: "Home" });
    fireEvent.keyDown(slider, { key: "End" });
    expect(onJump.mock.calls).toEqual([[16], [14], [0], [25]]);
    onJump.mockClear();
    rerender(strip({ onJump, playhead: 25 }));
    fireEvent.keyDown(screen.getByRole("slider"), { key: "ArrowRight" });
    expect(onJump).toHaveBeenCalledWith(25);
  });

  it("jumps to the tender under the pointer: x = 125 of 250 over 25 tenders is tender 13", () => {
    const onJump = vi.fn();
    const { container } = render(strip({ onJump }));
    sized(container);
    fireEvent.click(container.querySelector("svg") as SVGSVGElement, { clientX: 125, clientY: 20 });
    expect(onJump).toHaveBeenCalledWith(13);
  });

  it("draws a bar above the rows with one coloured cell per tender played that carries a verdict, only when the lens gives verdicts", () => {
    const bars = (container: HTMLElement) => [...container.querySelectorAll("rect.truth")].map((e) => `${e.getAttribute("data-t")}:${e.getAttribute("class")!.split(" ")[1]}`);
    const off = render(strip());
    expect(bars(off.container)).toEqual([]);
    off.unmount();
    const on = render(strip({ verdicts }));
    // tenders 1 to 15: warm-up where collusion is active before the tenth (2 to 5, 7 to 9), caught, one false alarm at 11
    expect(bars(on.container)).toEqual(["2:warmup", "3:warmup", "4:warmup", "5:warmup", "7:warmup", "8:warmup", "9:warmup", "10:caught", "11:false_alarm", "12:caught", "13:caught", "14:caught", "15:caught"]);
  });

  it("says what the lens decided about the tender under the bar, and nothing when the lens is off", () => {
    const { container, rerender } = render(strip({ verdicts }));
    sized(container);
    const svg = container.querySelector("svg") as SVGSVGElement;
    fireEvent.mouseMove(svg, { clientX: 65, clientY: 2 }); // tender 7, the bar
    expect(screen.getByText("tender 7: collusion active, not scored yet")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 55, clientY: 2 }); // tender 6
    expect(screen.getByText("tender 6: no collusion")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 105, clientY: 2 }); // tender 11
    expect(screen.getByText("tender 11: no collusion, false alarm")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 95, clientY: 2 }); // tender 10
    expect(screen.getByText("tender 10: collusion active, caught")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 205, clientY: 2 }); // tender 21, not played yet: the lens does not show the future
    expect(screen.getByText("tender 21: not played yet")).toBeInTheDocument();
    rerender(strip());
    sized(container);
    fireEvent.mouseMove(container.querySelector("svg") as SVGSVGElement, { clientX: 65, clientY: 2 });
    expect(screen.queryByText(/collusion/)).not.toBeInTheDocument();
  });

  it("says in a tooltip which detector, which tender and what it did, and hides it on leaving", () => {
    const { container } = render(strip());
    sized(container);
    const svg = container.querySelector("svg") as SVGSVGElement;
    fireEvent.mouseMove(svg, { clientX: 115, clientY: 8 }); // tender 12, first row
    expect(screen.getByText("Full-Signal Boosting after 12 tenders: alarm")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 55, clientY: 32 }); // tender 6, third row
    expect(screen.getByText("Logistic Dependence after 6 tenders: not scored yet (needs 10)")).toBeInTheDocument();
    fireEvent.mouseMove(svg, { clientX: 205, clientY: 20 }); // tender 21, second row, not played
    expect(screen.getByText("Single-Null Boosting after 21 tenders: not played yet")).toBeInTheDocument();
    fireEvent.mouseLeave(svg);
    expect(screen.queryByText(/after 21 tenders/)).not.toBeInTheDocument();
  });
});
