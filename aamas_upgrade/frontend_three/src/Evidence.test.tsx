import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Evidence from "./Evidence";
import { makeRun } from "./test/fixtures";

describe("Evidence", () => {
  it("waits before the first tender is open", () => {
    render(<Evidence run={makeRun()} index={null} progress={1} />);
    expect(screen.getByText(/appears here as it is opened/)).toBeInTheDocument();
  });

  it("says it is reading when the screens have not arrived", () => {
    render(<Evidence run={{ ...makeRun(), screens: null }} index={0} progress={1} />);
    expect(screen.getByText(/Reading this tender/)).toBeInTheDocument();
  });

  it("shows the tender's own screens and counts them up with progress", () => {
    const { rerender } = render(<Evidence run={makeRun()} index={2} progress={1} />);
    expect(screen.getByText("tender 3")).toBeInTheDocument();
    expect(screen.getByText("0.070")).toBeInTheDocument(); // cv of tender 3 = 0.05 + 2 * 0.01
    expect(screen.getByText("0.140")).toBeInTheDocument(); // gap = 2 x cv
    rerender(<Evidence run={makeRun()} index={2} progress={0} />);
    expect(screen.getAllByText("0.000")).toHaveLength(3); // spread, gap and relative distance all start at zero
  });

  it("flags the tightest tenth by CV rank and handles tenders without a rank", () => {
    const run = makeRun({ n: 25 });
    const { rerender } = render(<Evidence run={run} index={1} progress={1} />);
    expect(screen.getByText(/CV rank 2 of 25 - tightest tenth/)).toBeInTheDocument();
    rerender(<Evidence run={run} index={20} progress={1} />);
    expect(screen.getByText("CV rank 21 of 25")).toBeInTheDocument();
    const noRank = { ...run, screens: { screens: run.screens!.screens, cv_rank: run.screens!.cv_rank.map(() => null) } };
    rerender(<Evidence run={noRank} index={0} progress={1} />);
    expect(screen.getByText(/CV rank n\/a/)).toBeInTheDocument();
  });
});
