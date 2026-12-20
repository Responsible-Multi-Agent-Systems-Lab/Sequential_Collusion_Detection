import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import LensBar from "./LensBar";
import { makeRun } from "./test/fixtures";

describe("LensBar", () => {
  it("names the four verdicts in words and says an alarm is a market-level verdict", () => {
    render(<LensBar run={makeRun()} regulator="full_signal_boosting" playhead={15} />);
    for (const word of ["CAUGHT", "MISSED", "FALSE ALARM", "NOT SCORED"]) expect(screen.getByText(word)).toBeInTheDocument();
    expect(screen.getByText("An alarm is a market-level verdict after that many tenders, not a verdict on that tender.")).toBeInTheDocument();
  });

  it("counts the tenders played that carry collusion and what the chosen regulator did", () => {
    // collusion is active in 12 of the first 15 tenders; full_signal_boosting alarms from tender 10 on, so it
    // catches the 5 collusive tenders from 10 to 15 and gives 1 false alarm, at tender 11
    render(<LensBar run={makeRun({ n: 25, earlyAlarms: ["full_signal_boosting"] })} regulator="full_signal_boosting" playhead={15} />);
    expect(screen.getByText("collusion active: 12 of 15 tenders played")).toBeInTheDocument();
    expect(screen.getByText("Full-Signal Boosting: 5 of 5 collusive tenders caught, 1 false alarm in 1 honest tender.")).toBeInTheDocument();
  });

  it("says so when the market is honest", () => {
    render(<LensBar run={makeRun({ collusive: false, earlyAlarms: ["full_signal_boosting"] })} regulator="full_signal_boosting" playhead={15} />);
    expect(screen.getByText("no collusion in this market")).toBeInTheDocument();
    expect(screen.getByText("Full-Signal Boosting: no collusive tenders scored, 6 false alarms in 6 honest tenders.")).toBeInTheDocument();
  });

  it("labels a real window's red as the source's own labels", () => {
    const run = makeRun();
    run.params = { ...run.params, mechanism: "real_italy" };
    render(<LensBar run={run} regulator="benford" playhead={6} />);
    expect(screen.getByText("labelled collusive in the source: 4 of 6 tenders played")).toBeInTheDocument();
  });
});
