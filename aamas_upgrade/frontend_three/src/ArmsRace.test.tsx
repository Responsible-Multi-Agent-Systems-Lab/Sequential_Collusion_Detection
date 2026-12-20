import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import ArmsRace from "./ArmsRace";
import { makeRace } from "./test/fixtures";

describe("ArmsRace", () => {
  it("explains one round and states how uncertain the held-out rates are", () => {
    render(<ArmsRace result={makeRace()} />);
    expect(screen.getByText(/Each round the cartel agent learns against the regulator as it stands/)).toBeInTheDocument();
    expect(screen.getByText(/3 rounds, 200 tries per round/)).toBeInTheDocument();
    expect(screen.getByText(/share of 60 fresh markets that were never used for training/)).toBeInTheDocument();
    expect(screen.getByText(/Simulated data only/)).toBeInTheDocument();
  });

  it("draws four series with one point per round and labels the last value of each", () => {
    const { container } = render(<ArmsRace result={makeRace()} />);
    const svg = screen.getByRole("img", { name: /Evasion and no-alarm rates by round/ });
    expect(svg.querySelectorAll("polyline")).toHaveLength(4);
    expect(svg.querySelectorAll("circle")).toHaveLength(12); // 4 series x 3 rounds
    expect(within(svg as unknown as HTMLElement).getByText("round 3")).toBeInTheDocument();
    expect(container.querySelectorAll(".legend span")).toHaveLength(4);
    expect(within(svg as unknown as HTMLElement).getByText("after 40%")).toBeInTheDocument();
    expect(within(svg as unknown as HTMLElement).getByText("honest 87%")).toBeInTheDocument();
  });

  it("shows the exact numbers per round in a table", () => {
    render(<ArmsRace result={makeRace()} />);
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4); // header + 3 rounds
    expect(within(rows[1]).getByText("infl 25% gap 25%")).toBeInTheDocument();
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["1", "infl 25% gap 25%", "70%", "50%", "10%", "90%", "200"]);
    expect(within(rows[3]).getAllByRole("cell")[6].textContent).toBe("600");
  });

  it("reads the numbers back in plain sentences, without inventing a conclusion", () => {
    render(<ArmsRace result={makeRace()} />);
    expect(screen.getByText(/Round 1: the cartel found a setting that evaded 70% of fresh markets; after the regulator retrained on that round's markets the same setting evaded 50%/)).toBeInTheDocument();
    expect(screen.getByText(/Round 3: the cartel evaded 60% against the regulator it trained against \(round 1: 70%\), and 40% after the update/)).toBeInTheDocument();
    expect(screen.getByText(/default cartel evaded 10% of fresh markets after round 1 and 5% after round 3/)).toBeInTheDocument();
  });

  it("warns when honest markets alarm noticeably more after retraining", () => {
    const res = makeRace();
    res.rounds[2].vs_regulator_after_update.honest_no_alarm = 0.6;
    render(<ArmsRace result={res} />);
    expect(screen.getByText(/more likely to alarm on honest markets, so part of any gain is more false alarms/)).toBeInTheDocument();
  });

  it("says there are no rounds when none were recorded", () => {
    const res = makeRace();
    res.rounds = [];
    render(<ArmsRace result={res} />);
    expect(screen.getByText("No rounds were recorded.")).toBeInTheDocument();
  });

  it("states its limits", () => {
    render(<ArmsRace result={makeRace()} />);
    expect(screen.getByText(/one scheme and one cartel size, a proxy reward/)).toBeInTheDocument();
  });
});
