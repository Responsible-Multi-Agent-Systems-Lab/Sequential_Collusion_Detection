import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { AboutBody, DetectorDetail, Drawer, ScoreboardBody, SetupSheet } from "./Drawers";
import { META, makeRun } from "./test/fixtures";
import type { Run, SimParams } from "./types";

const BASE: SimParams = { mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, cost_spread: null, seed: 7, cartel_size: null, cover: null };
const change = (el: HTMLElement, value: string | number) => fireEvent.change(el, { target: { value: String(value) } });

function Harness({ initial = BASE, onParams = (_p: SimParams) => {}, onRun = () => {}, busy = false, runs = [] as Run[], pinned = [] as number[], onPin = (_id: number) => {} }) {
  const [p, setP] = useState(initial);
  return <SetupSheet meta={META} params={p} busy={busy} runs={runs} currentId={runs[0]?.id ?? null} pinned={pinned} onChange={(x) => { setP(x); onParams(x); }} onRun={onRun} onPin={onPin} />;
}

describe("Drawer", () => {
  it("has a title, a close button and its content", () => {
    const onClose = vi.fn();
    render(<Drawer title="Scoreboard" onClose={onClose}><p>inside</p></Drawer>);
    expect(screen.getByRole("dialog", { name: "Scoreboard" })).toHaveTextContent("inside");
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe("SetupSheet", () => {
  it("offers every mechanism with readable names", () => {
    render(<Harness />);
    const names = screen.getAllByRole("option").map((o) => o.textContent);
    expect(names).toContain("honest (no cartel)");
    expect(names).toContain("uniform markup (not identifiable)");
  });

  it("shows the cartel section only for collusive schemes, and cover sliders only where they apply", () => {
    const { unmount } = render(<Harness />);
    expect(screen.getByText("Play the cartel")).toBeInTheDocument();
    expect(screen.getByLabelText(/Winner inflation, low/)).toBeInTheDocument();
    unmount();
    const b = render(<Harness initial={{ ...BASE, mechanism: "price_fixing" }} />);
    expect(screen.queryByLabelText(/Winner inflation, low/)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Cartel size/)).toBeInTheDocument();
    b.unmount();
    render(<Harness initial={{ ...BASE, mechanism: "honest" }} />);
    expect(screen.queryByText("Play the cartel")).not.toBeInTheDocument();
  });

  it("warns that uniform markup cannot be identified", () => {
    render(<Harness initial={{ ...BASE, mechanism: "uniform_markup" }} />);
    expect(screen.getByText(/Out of scope by design/)).toBeInTheDocument();
  });

  it("resets cartel size and cover parameters when the scheme changes", () => {
    const seen: SimParams[] = [];
    render(<Harness initial={{ ...BASE, cartel_size: 5, cover: { infl_lo: 0.2 } }} onParams={(p) => seen.push(p)} />);
    change(screen.getByLabelText("Cartel scheme"), "price_fixing");
    expect(seen.at(-1)).toMatchObject({ mechanism: "price_fixing", cartel_size: null, cover: null });
  });

  it("caps the cartel when firms shrink and keeps high cover values at or above the low ones", () => {
    const seen: SimParams[] = [];
    render(<Harness initial={{ ...BASE, n_firms: 20, cartel_size: 15, cover: { infl_lo: 0.05, infl_hi: 0.1 } }} onParams={(p) => seen.push(p)} />);
    change(screen.getByLabelText(/Firms:/), 8);
    expect(seen.at(-1)).toMatchObject({ n_firms: 8, cartel_size: 8 });
    change(screen.getByLabelText(/Winner inflation, low/), 0.3);
    expect(seen.at(-1)?.cover).toMatchObject({ infl_lo: 0.3, infl_hi: 0.3 });
  });

  it("toggles random and set, clamps the seed and makes new ones", () => {
    const seen: SimParams[] = [];
    render(<Harness onParams={(p) => seen.push(p)} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Fix a value" })[0]);
    expect(seen.at(-1)?.cost_spread).toBe(0.12);
    change(screen.getByLabelText(/^Seed/), -5);
    expect(seen.at(-1)?.seed).toBe(0);
    change(screen.getByLabelText(/^Seed/), 12.7);
    expect(seen.at(-1)?.seed).toBe(12);
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    fireEvent.click(screen.getByRole("button", { name: "New random seed" }));
    expect(seen.at(-1)?.seed).toBe(50000);
    vi.restoreAllMocks();
  });

  it("runs on click and disables the button while busy", () => {
    const onRun = vi.fn();
    const { unmount } = render(<Harness onRun={onRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    expect(onRun).toHaveBeenCalledTimes(1);
    unmount();
    render(<Harness busy />);
    expect(screen.getByRole("button", { name: "Opening the tender..." })).toBeDisabled();
  });

  it("lists runs with a caught-by meter and pins them", () => {
    const onPin = vi.fn();
    const a = makeRun({ id: 2, finalAlarms: ["full_signal_boosting", "single_null_boosting"] });
    const b = makeRun({ id: 1, finalAlarms: [] });
    render(<Harness runs={[a, b]} pinned={[1]} onPin={onPin} />);
    expect(screen.getByLabelText("caught by 2 of 4")).toBeInTheDocument();
    expect(screen.getByLabelText("caught by 0 of 4")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "pinned" })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "pin" })[0]);
    expect(onPin).toHaveBeenCalledWith(2);
  });

  it("stamps EVADED when a cartel slipped past all four", () => {
    render(<Harness runs={[makeRun({ id: 1, finalAlarms: [] })]} />);
    expect(screen.getByText("EVADED")).toBeInTheDocument();
  });

  it("says when an honest market raised a false alarm", () => {
    render(<Harness runs={[makeRun({ id: 1, collusive: false, finalAlarms: ["logistic_dependence"] })]} />);
    expect(screen.getByText(/False alarm in the last run/)).toBeInTheDocument();
  });
});

describe("DetectorDetail", () => {
  it("explains that there are no scores before ten tenders", () => {
    render(<DetectorDetail name="full_signal_boosting" run={makeRun({ withScores: false })} scoreboard={null} credited={false} />);
    expect(screen.getByText(/needs 10 tenders/)).toBeInTheDocument();
    expect(screen.getByText(/simulated result is not available/)).toBeInTheDocument();
  });

  it("draws the score trace and reads the simulated AUC from the scoreboard", () => {
    const { container } = render(<DetectorDetail name="full_signal_boosting" run={makeRun({ finalAlarms: ["full_signal_boosting"] })} scoreboard={{ simulated_macro_auc: { full_signal_boosting: 0.862 }, real: null }} credited={false} />);
    expect(container.querySelectorAll("polyline")).toHaveLength(1);
    expect(container.querySelectorAll("circle")).toHaveLength(16);
    expect(screen.getByText(/0\.862/)).toBeInTheDocument();
    expect(screen.getByText(/none of our detectors beat the simple published/)).toBeInTheDocument();
  });

  it("credits published methods as not ours", () => {
    render(<DetectorDetail name="pub:benford" run={null} scoreboard={null} credited />);
    expect(screen.getByText(/credited to its authors and is not their code/)).toBeInTheDocument();
  });
});

describe("ScoreboardBody", () => {
  it("shows a loading note, then bars with ours highlighted", () => {
    const { unmount } = render(<ScoreboardBody scoreboard={null} />);
    expect(screen.getByText(/Loading the scoreboard/)).toBeInTheDocument();
    unmount();
    const { container } = render(<ScoreboardBody scoreboard={{ simulated_macro_auc: { full_signal_boosting: 0.862, "pub:benford": 0.582 }, real: null }} />);
    expect(container.querySelectorAll(".fill.ours")).toHaveLength(1);
    expect(container.querySelectorAll(".fill")).toHaveLength(2);
    expect(screen.getByText("0.862")).toBeInTheDocument();
    expect(screen.getByText(/withheld in this build until the dataset licence/)).toBeInTheDocument();
  });

  it("shows the real-tender table only when the backend returns it", () => {
    render(<ScoreboardBody scoreboard={{ simulated_macro_auc: { full_signal_boosting: 0.862 }, real: { "full_signal_boosting|brazil": 0.8, "CV screen (credited)|brazil": 0.894 } }} />);
    expect(screen.getByText("0.894")).toBeInTheDocument();
    expect(screen.queryByText(/withheld/)).not.toBeInTheDocument();
  });
});

describe("AboutBody", () => {
  it("states the limits and credits", () => {
    render(<AboutBody />);
    expect(screen.getByText(/none of our detectors beat the published coefficient-of-variation screen/)).toBeInTheDocument();
    expect(screen.getByText(/Uniform-markup collusion cannot be identified/)).toBeInTheDocument();
    expect(screen.getByText(/never from the animation/)).toBeInTheDocument();
  });
});
