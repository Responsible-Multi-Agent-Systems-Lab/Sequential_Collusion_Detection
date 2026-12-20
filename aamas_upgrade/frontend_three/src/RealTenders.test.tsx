import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import RealTenders, { comparisonSentence, methodRows, pickWindow } from "./RealTenders";
import { makeRealSummary } from "./test/fixtures";
import type { Load } from "./useLoad";
import type { RealSummary } from "./types";

const ready = (v: RealSummary = makeRealSummary()): Load<RealSummary> => ({ status: "ready", value: v });
const props = (over: Partial<Parameters<typeof RealTenders>[0]> = {}) => ({ load: ready(), onRetry: vi.fn(), onPlay: vi.fn(), busy: false, ...over });

describe("methodRows", () => {
  it("keeps one country, sorts best first and marks ours, the CV screen and the other credited methods", () => {
    const rows = methodRows(makeRealSummary().scores!, "italy");
    expect(rows.map((r) => [r.method, r.kind])).toEqual([
      ["CV screen (credited)", "cv"],
      ["variance_screen", "credited"],
      ["Full-Signal Boosting", "ours"],
      ["Bandit-Selected Boosting", "ours"],
    ]);
  });
});

describe("comparisonSentence", () => {
  it("says below when our best detector is under the CV screen", () => {
    expect(comparisonSentence(methodRows(makeRealSummary().scores!, "italy"))).toBe("Our best detector here is Full-Signal Boosting at AUC 0.473, below the published CV screen at 0.630.");
  });
  it("says above when it is over, and is empty without a CV row", () => {
    expect(comparisonSentence(methodRows(makeRealSummary().scores!, "brazil"))).toContain("above the published CV screen");
    expect(comparisonSentence([{ method: "full_signal_boosting", kind: "ours", auc: 0.5 }])).toBe("");
  });
});

describe("pickWindow", () => {
  it("finds the window with the most or the least labelled-collusive tenders", () => {
    const c = makeRealSummary().countries!.italy;
    expect(pickWindow(c, "most")).toBe(1);
    expect(pickWindow(c, "least")).toBe(3);
  });
});

describe("RealTenders", () => {
  it("always says where the data come from, what is and is not verified, and whose labels they are", () => {
    render(<RealTenders {...props()} />);
    expect(screen.getByText(/García Rodríguez, Rodríguez-Montequín, Ballesteros-Pérez, Love and Signor \(2022\)/)).toBeInTheDocument();
    expect(screen.getByText(/CC BY-NC-ND 4\.0/)).toBeInTheDocument();
    expect(screen.getByText(/licence of the data file itself is not verified/)).toBeInTheDocument();
    expect(screen.getByText(/Labelled collusive.*is the source's label, not ours/)).toBeInTheDocument();
  });

  it("shows a loading note, and an error with Retry", () => {
    const { rerender } = render(<RealTenders {...props({ load: { status: "loading" } })} />);
    expect(screen.getByText("Reading the real tenders...")).toBeInTheDocument();
    const onRetry = vi.fn();
    rerender(<RealTenders {...props({ load: { status: "failed", error: "boom" }, onRetry })} />);
    expect(screen.getByText("The real tenders could not be loaded: boom")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("says where it looked and how to point it elsewhere when the files are missing", () => {
    render(<RealTenders {...props({ load: ready({ available: false, data_dir: "C:/nowhere" }) })} />);
    expect(screen.getByText("The real-tender files were not found in C:/nowhere.")).toBeInTheDocument();
    expect(screen.getByText(/BIDRIG_REAL_DATA/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play this window on the desk" })).not.toBeInTheDocument();
  });

  it("starts on the most labelled-collusive Italian window and describes it", () => {
    render(<RealTenders {...props()} />);
    expect(screen.getByLabelText("Window 2 of 4: tenders 6 to 35, 27 of 30 labelled collusive")).toBeInTheDocument();
    expect(screen.getByText("Italy (Turin road works)")).toBeInTheDocument();
  });

  it("moves the slider with the two quick picks and plays the chosen window", () => {
    const onPlay = vi.fn();
    render(<RealTenders {...props({ onPlay })} />);
    fireEvent.click(screen.getByRole("button", { name: "Least labelled-collusive window" }));
    expect(screen.getByLabelText(/Window 4 of 4: tenders 16 to 45, 0 of 30 labelled collusive/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Play this window on the desk" }));
    expect(onPlay).toHaveBeenCalledWith("italy", 15);
    fireEvent.change(screen.getByLabelText(/^Window/), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "Play this window on the desk" }));
    expect(onPlay).toHaveBeenLastCalledWith("italy", 0);
  });

  it("switches country, with its own facts, window range and results", () => {
    const onPlay = vi.fn();
    render(<RealTenders {...props({ onPlay })} />);
    fireEvent.click(screen.getByRole("button", { name: "Brazil (Petrobras)" }));
    expect(screen.getByLabelText(/Window 3 of 3/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "How the detectors did on Brazil (Petrobras)" })).toBeInTheDocument();
    expect(screen.getByText(/Our best detector here is Full-Signal Boosting at AUC 0.950, above the published CV screen at 0.894/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Play this window on the desk" }));
    expect(onPlay).toHaveBeenCalledWith("brazil", 10);
  });

  it("labels each result row as ours or credited, and states the small-sample limit", () => {
    render(<RealTenders {...props()} />);
    const rows = screen.getAllByRole("row");
    const cvRow = rows.find((r) => within(r).queryByText("CV screen (credited)"));
    expect(within(cvRow!).getByText("published CV screen (credited)")).toBeInTheDocument();
    expect(screen.getAllByText("ours").length).toBe(2);
    expect(screen.getByText(/Brazil has 101 tenders/)).toBeInTheDocument();
  });

  it("disables the play button while a window is loading, and explains the first-play wait", () => {
    render(<RealTenders {...props({ busy: true })} />);
    expect(screen.getByRole("button", { name: "Loading the window..." })).toBeDisabled();
    expect(screen.getByText(/takes about a minute to score; replays are instant/)).toBeInTheDocument();
  });
});
