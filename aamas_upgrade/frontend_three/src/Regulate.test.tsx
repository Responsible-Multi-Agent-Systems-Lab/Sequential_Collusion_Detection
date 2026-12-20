import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import * as api from "./api";
import Regulate from "./Regulate";
import { makeRegulate } from "./test/fixtures";

const mocked = vi.mocked(api);
afterEach(() => vi.clearAllMocks());
const run = () => fireEvent.click(screen.getByRole("button", { name: "Run my regulator" }));

describe("Regulate", () => {
  it("explains the rules and starts at the project setting", () => {
    render(<Regulate />);
    expect(screen.getByText(/You are the regulator/)).toBeInTheDocument();
    expect(screen.getByLabelText("Each detector may alarm on 5% of honest markets")).toBeInTheDocument();
    expect(screen.getByLabelText("Act when at least 1 of 4 detectors alarm")).toBeInTheDocument();
  });

  it("sends the chosen false-alarm level and number of detectors that must agree", async () => {
    mocked.postRegulate.mockResolvedValue(makeRegulate());
    render(<Regulate />);
    fireEvent.change(screen.getByLabelText(/Each detector may alarm on/), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText(/Act when at least/), { target: { value: "3" } });
    expect(screen.getByLabelText("Each detector may alarm on 20% of honest markets")).toBeInTheDocument();
    run();
    await screen.findByText("What your regulator did");
    expect(mocked.postRegulate).toHaveBeenCalledWith(0.2, 3);
  });

  it("shows what was acted on per kind next to the project setting, and both net scores", async () => {
    mocked.postRegulate.mockResolvedValue(makeRegulate());
    render(<Regulate />);
    run();
    await screen.findByText("What your regulator did");
    const rows = screen.getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["honest markets", "3 of 20", "15%", "20%"]);
    expect(within(rows[3]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["learned cartel", "9 of 20", "45%", "60%"]);
    expect(screen.getByText(/Net score:/).textContent).toContain("24");
    expect(screen.getByText(/scores 27 on the same markets/)).toBeInTheDocument();
  });

  it("draws every setting as a dot and the visitor's own as a highlighted dot", async () => {
    mocked.postRegulate.mockResolvedValue(makeRegulate());
    render(<Regulate />);
    run();
    const svg = await screen.findByRole("img", { name: /Learned-cartel catch rate/ });
    expect(svg.querySelectorAll("circle")).toHaveLength(4); // 3 settings + the visitor
    expect(screen.getByTestId("mine")).toBeInTheDocument();
    expect(screen.getByText(/steps of 5 points/)).toBeInTheDocument();
  });

  it("marks the stops of both sliders, so a step can be seen before it is dragged to", () => {
    const { container } = render(<Regulate />);
    const stops = [...container.querySelectorAll(".stops")].map((s) => [...s.querySelectorAll("span")].map((x) => x.textContent));
    expect(stops).toEqual([["1%", "2%", "5%", "10%", "20%"], ["1", "2", "3", "4"]]);
  });

  it("does not run by itself before the first run: moving a slider only changes the setting", () => {
    render(<Regulate />);
    fireEvent.change(screen.getByLabelText(/Each detector may alarm on/), { target: { value: "0" } });
    expect(mocked.postRegulate).not.toHaveBeenCalled();
  });

  it("says which setting the table on the screen was made with", async () => {
    mocked.postRegulate.mockResolvedValue(makeRegulate());
    render(<Regulate />);
    run();
    expect(await screen.findByText("Showing: each detector at 5%, act when at least 1 of 4 alarm.")).toBeInTheDocument();
  });

  it("after a first run, moving a slider runs the new setting and replaces the score", async () => {
    mocked.postRegulate.mockResolvedValueOnce(makeRegulate()).mockResolvedValueOnce({ ...makeRegulate(), net: 31 });
    render(<Regulate />);
    run();
    await waitFor(() => expect(screen.getByText(/Net score:/).textContent).toContain("24"));
    fireEvent.change(screen.getByLabelText(/Act when at least/), { target: { value: "3" } });
    await waitFor(() => expect(screen.getByText(/Net score:/).textContent).toContain("31"));
    expect(mocked.postRegulate).toHaveBeenCalledTimes(2);
    expect(mocked.postRegulate).toHaveBeenLastCalledWith(0.05, 3);
    expect(screen.getByText("Showing: each detector at 5%, act when at least 3 of 4 alarm.")).toBeInTheDocument();
  });

  it("marks the old table as out of date while the answer for a new setting is on its way", async () => {
    let answer: (r: ReturnType<typeof makeRegulate>) => void = () => {};
    mocked.postRegulate.mockResolvedValueOnce(makeRegulate()).mockReturnValueOnce(new Promise((res) => { answer = res; }));
    render(<Regulate />);
    run();
    await screen.findByText(/Net score:/);
    fireEvent.change(screen.getByLabelText(/Each detector may alarm on/), { target: { value: "4" } });
    const shown = await screen.findByText(/Updating for each detector at 20%/);
    expect(shown.closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
    answer({ ...makeRegulate(), net: 9 });
    await waitFor(() => expect(screen.getByText(/Net score:/).textContent).toContain("9"));
    expect(screen.queryByText(/Updating for/)).not.toBeInTheDocument();
  });

  it("runs a slider move made while the first answer was still being worked out, once that answer arrives", async () => {
    let first: (r: ReturnType<typeof makeRegulate>) => void = () => {};
    mocked.postRegulate.mockReturnValueOnce(new Promise((res) => { first = res; })).mockResolvedValueOnce({ ...makeRegulate(), net: 5 });
    render(<Regulate />);
    run();
    fireEvent.change(screen.getByLabelText(/Act when at least/), { target: { value: "2" } });
    expect(mocked.postRegulate).toHaveBeenCalledTimes(1);
    first(makeRegulate());
    await waitFor(() => expect(mocked.postRegulate).toHaveBeenCalledTimes(2));
    expect(mocked.postRegulate).toHaveBeenLastCalledWith(0.05, 2);
    await waitFor(() => expect(screen.getByText(/Net score:/).textContent).toContain("5"));
  });

  it("shows an error from a re-run once and does not keep retrying", async () => {
    mocked.postRegulate.mockResolvedValueOnce(makeRegulate()).mockRejectedValueOnce(new Error("model not ready"));
    render(<Regulate />);
    run();
    await screen.findByText(/Net score:/);
    fireEvent.change(screen.getByLabelText(/Act when at least/), { target: { value: "4" } });
    await screen.findByText("model not ready");
    await new Promise((r) => setTimeout(r, 50));
    expect(mocked.postRegulate).toHaveBeenCalledTimes(2);
    // moving the slider again clears the message and tries again
    mocked.postRegulate.mockResolvedValueOnce({ ...makeRegulate(), net: 7 });
    fireEvent.change(screen.getByLabelText(/Act when at least/), { target: { value: "3" } });
    await waitFor(() => expect(screen.getByText(/Net score:/).textContent).toContain("7"));
    expect(screen.queryByText("model not ready")).not.toBeInTheDocument();
  });

  it("disables the button while it works and shows a server error without breaking", async () => {
    let reject: (e: Error) => void = () => {};
    mocked.postRegulate.mockReturnValue(new Promise((_, rej) => { reject = rej; }));
    render(<Regulate />);
    run();
    expect(screen.getByRole("button", { name: /Acting on 60 markets/ })).toBeDisabled();
    reject(new Error("model not ready"));
    await waitFor(() => expect(screen.getByText("model not ready")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Run my regulator" })).toBeEnabled();
  });
});
