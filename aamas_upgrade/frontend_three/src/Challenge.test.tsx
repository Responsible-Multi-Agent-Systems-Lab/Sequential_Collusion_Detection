import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import * as api from "./api";
import Challenge from "./Challenge";
import type { ChallengeResult } from "./types";

const mocked = vi.mocked(api);

function result(over: Partial<ChallengeResult> = {}): ChallengeResult {
  return {
    inflation: 0.1,
    gap: 0.05,
    markets: 6,
    evaded: 2,
    evasion_rate: 2 / 6,
    overcharge_if_undetected: 0.075,
    score: 0.025,
    results: [
      { seed: 8000, evaded: true, alarmed: [] },
      { seed: 8001, evaded: false, alarmed: ["full_signal_boosting", "single_null_boosting"] },
      { seed: 8002, evaded: false, alarmed: ["logistic_dependence"] },
      { seed: 8003, evaded: true, alarmed: [] },
      { seed: 8004, evaded: false, alarmed: ["full_signal_boosting"] },
      { seed: 8005, evaded: false, alarmed: ["bandit_selected_boosting"] },
    ],
    reference: { n: 60, default_cartel: { evasion_rate: 0.13, score: 0.013 }, learned_cartel: { evasion_rate: 0.68, score: 0.128 } },
    ...over,
  };
}
afterEach(() => vi.clearAllMocks());

describe("Challenge", () => {
  it("explains the rules and starts with sensible settings", () => {
    render(<Challenge />);
    expect(screen.getByText(/You are the cartel/)).toBeInTheDocument();
    expect(screen.getByText(/Alarm in a market and that market scores zero/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Winner inflation, up to 10%/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Cover gap, up to 5%/)).toBeInTheDocument();
  });

  it("sends the chosen settings and shows one chip per market, with which detectors caught it", async () => {
    mocked.postChallenge.mockResolvedValue(result());
    render(<Challenge />);
    fireEvent.change(screen.getByLabelText(/Winner inflation/), { target: { value: "0.25" } });
    fireEvent.change(screen.getByLabelText(/Cover gap/), { target: { value: "0.2" } });
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    await screen.findByText("Your six markets");
    expect(mocked.postChallenge).toHaveBeenCalledWith(0.25, 0.2);
    const chips = within(screen.getByLabelText("Result per market")).getAllByText(/evaded|caught by/);
    expect(chips.map((c) => c.textContent)).toEqual(["evaded", "caught by 2", "caught by 1", "evaded", "caught by 1", "caught by 1"]);
    expect(chips[1]).toHaveAttribute("title", "alarmed: Full-Signal Boosting, Single-Null Boosting");
  });

  it("shows the visitor's score and compares it with the default cartel and the learned agent", async () => {
    mocked.postChallenge.mockResolvedValue(result());
    render(<Challenge />);
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    await screen.findByText(/Evaded 2 of 6 \(33%\)/);
    expect(screen.getByText(/Your score \(overcharge times the share evaded\)/)).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1]).getByText("you (6 markets)")).toBeInTheDocument();
    expect(within(rows[2]).getByText("default cartel (60 markets)")).toBeInTheDocument();
    expect(within(rows[3]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["learned agent (60 markets)", "68%", "12.8%"]);
  });

  it("is honest that six markets are a small sample, and says whether the visitor beat the agent on this sample", async () => {
    mocked.postChallenge.mockResolvedValue(result({ score: 0.2 }));
    const { unmount } = render(<Challenge />);
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    await screen.findByText(/Six markets are a small sample/);
    expect(screen.getByText(/You scored above the learned agent's average on this sample/)).toBeInTheDocument();
    unmount();
    mocked.postChallenge.mockResolvedValue(result({ score: 0.01 }));
    render(<Challenge />);
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    await screen.findByText(/at or below the learned agent's average on this sample/);
  });

  it("works without reference numbers", async () => {
    mocked.postChallenge.mockResolvedValue(result({ reference: undefined }));
    render(<Challenge />);
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    await screen.findByText("Your six markets");
    expect(screen.queryByText("Against the agents")).not.toBeInTheDocument();
  });

  it("disables the button while playing and shows a server error without breaking", async () => {
    let reject: (e: Error) => void = () => {};
    mocked.postChallenge.mockReturnValue(new Promise((_, rej) => { reject = rej; }));
    render(<Challenge />);
    fireEvent.click(screen.getByRole("button", { name: "Play my cartel" }));
    expect(screen.getByRole("button", { name: "Playing six markets..." })).toBeDisabled();
    reject(new Error("model not ready"));
    await waitFor(() => expect(screen.getByText("model not ready")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Play my cartel" })).toBeEnabled();
  });
});
