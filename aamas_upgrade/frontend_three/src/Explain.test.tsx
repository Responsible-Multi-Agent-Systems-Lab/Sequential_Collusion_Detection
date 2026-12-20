import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import * as api from "./api";
import Explain from "./Explain";
import { makeExplain, makeMarket } from "./test/fixtures";

const mocked = vi.mocked(api);
afterEach(() => vi.clearAllMocks());

const ask = () => fireEvent.click(screen.getByRole("button", { name: "Why this score?" }));

describe("Explain", () => {
  it("asks only when the visitor clicks, then sends the current market", async () => {
    mocked.postExplain.mockResolvedValue(makeExplain());
    const market = makeMarket();
    render(<Explain name="full_signal_boosting" market={market} />);
    expect(mocked.postExplain).not.toHaveBeenCalled();
    ask();
    await screen.findByText(/This detector alarmed \(score 0.80 against a threshold of 0.50\)/);
    expect(mocked.postExplain).toHaveBeenCalledWith(market);
  });

  it("draws one bar per signal group, largest first, with the drop as a number", async () => {
    mocked.postExplain.mockResolvedValue(makeExplain());
    render(<Explain name="full_signal_boosting" market={makeMarket()} />);
    ask();
    const bars = await screen.findByLabelText("Score drop by signal group");
    expect(within(bars).getAllByText(/^(lit|dep|part)$/).map((e) => e.textContent)).toEqual(["lit", "dep", "part"]);
    expect(within(bars).getByText("0.40")).toBeInTheDocument();
    expect(within(bars).getByText("-0.02")).toBeInTheDocument();
  });

  it("lists the top single signals against the honest median and shows a missing value in words", async () => {
    mocked.postExplain.mockResolvedValue(makeExplain());
    render(<Explain name="full_signal_boosting" market={makeMarket()} />);
    ask();
    await screen.findByText("lit_cv_mean");
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["lit_cv_mean", "0.0210", "0.0600", "0.30"]);
    expect(within(rows[2]).getAllByRole("cell")[1].textContent).toBe("no value");
  });

  it("says plainly when the detector did not alarm, and carries the caveat", async () => {
    const e = makeExplain();
    e.detectors.full_signal_boosting.alarm = false;
    e.detectors.full_signal_boosting.score = 0.2;
    mocked.postExplain.mockResolvedValue(e);
    render(<Explain name="full_signal_boosting" market={makeMarket()} />);
    ask();
    await screen.findByText(/did not alarm \(score 0.20/);
    expect(screen.getByText(/not proof of collusion/)).toBeInTheDocument();
  });

  it("shows an error and lets the visitor try again", async () => {
    mocked.postExplain.mockRejectedValue(new Error("model not ready"));
    render(<Explain name="full_signal_boosting" market={makeMarket()} />);
    ask();
    await waitFor(() => expect(screen.getByText("model not ready")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Why this score?" })).toBeEnabled();
  });

  it("reports a detector missing from the answer", async () => {
    mocked.postExplain.mockResolvedValue(makeExplain("single_null_boosting"));
    render(<Explain name="full_signal_boosting" market={makeMarket()} />);
    ask();
    await screen.findByText("no explanation for this detector");
  });
});
