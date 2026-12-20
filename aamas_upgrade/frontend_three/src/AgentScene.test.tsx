import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import AgentScene from "./AgentScene";
import { makePolicy } from "./test/fixtures";

describe("AgentScene", () => {
  it("explains the agent, its reward and its regulator from the recorded policy", () => {
    render(<AgentScene policy={makePolicy()} onRun={() => {}} />);
    expect(screen.getByText(/cover-bidding cartel of 4 firms among 12/)).toBeInTheDocument();
    expect(screen.getByText(/20 tries/)).toBeInTheDocument();
    expect(screen.getByText(/a proxy, not a profit/)).toBeInTheDocument();
    expect(screen.getByText(/it does not adapt back/)).toBeInTheDocument();
  });

  it("reports the held-out numbers for both cartels, as recorded", () => {
    render(<AgentScene policy={makePolicy()} onRun={() => {}} />);
    expect(screen.getByText(/On 60 fresh markets the agent never trained on/)).toBeInTheDocument();
    expect(screen.getByText("13%")).toBeInTheDocument();
    expect(screen.getByText("68%")).toBeInTheDocument();
    expect(screen.getByText(/1\.3% for the default cartel, 12\.8% for the learned one/)).toBeInTheDocument();
  });

  it("draws one cell per setting with its evasion rate and marks the chosen one", () => {
    render(<AgentScene policy={makePolicy()} onRun={() => {}} />);
    const table = screen.getByRole("table", { name: /Evasion rate by winner inflation and cover gap/ });
    const cells = within(table).getAllByRole("cell");
    expect(cells.map((c) => c.textContent)).toEqual(["0%", "40%", "0%", "80%"]);
    expect(cells[3]).toHaveClass("best");
    expect(cells[3]).toHaveAttribute("title", expect.stringContaining("5 tries, evaded 80%"));
    expect(cells.filter((c) => c.classList.contains("best"))).toHaveLength(1);
  });

  it("warns when the chosen setting is on the edge of the grid", () => {
    render(<AgentScene policy={makePolicy()} onRun={() => {}} />);
    expect(screen.getByText(/on the edge of the grid, so a larger grid might do better/)).toBeInTheDocument();
  });

  it("draws the learning curve", () => {
    render(<AgentScene policy={makePolicy()} onRun={() => {}} />);
    const svg = screen.getByRole("img", { name: /Average overcharge per try/ });
    expect(svg.querySelectorAll("polyline")).toHaveLength(1);
    expect(within(svg as unknown as HTMLElement).getByText("try 20")).toBeInTheDocument();
  });

  it("runs the default and the learned cartel on the chosen seed with the recorded parameters", () => {
    const onRun = vi.fn();
    render(<AgentScene policy={makePolicy()} onRun={onRun} />);
    fireEvent.change(screen.getByLabelText("Market seed"), { target: { value: "33" } });
    fireEvent.click(screen.getByRole("button", { name: "Run the default cartel" }));
    fireEvent.click(screen.getByRole("button", { name: "Run the learned cartel" }));
    expect(onRun.mock.calls[0][0]).toEqual({ mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, cost_spread: null, seed: 33, cartel_size: 4, cover: { infl_lo: 0.05, infl_hi: 0.15, gap_lo: 0.02, gap_hi: 0.08 } });
    expect(onRun.mock.calls[1][0]).toMatchObject({ seed: 33, cartel_size: 4, cover: { infl_lo: 0.125, infl_hi: 0.25, gap_lo: 0.125, gap_hi: 0.25 } });
    expect(onRun.mock.calls[1][1]).toBe("learned cartel");
  });

  it("clamps the seed to a non-negative whole number and states its limits", () => {
    const onRun = vi.fn();
    render(<AgentScene policy={makePolicy()} onRun={onRun} />);
    fireEvent.change(screen.getByLabelText("Market seed"), { target: { value: "-8" } });
    fireEvent.click(screen.getByRole("button", { name: "Run the learned cartel" }));
    expect(onRun.mock.calls[0][0].seed).toBe(0);
    expect(screen.getByText(/It is not a claim about real cartels/)).toBeInTheDocument();
  });
});
