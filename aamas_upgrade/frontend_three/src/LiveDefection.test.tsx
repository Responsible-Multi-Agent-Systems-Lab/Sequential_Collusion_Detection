import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import * as api from "./api";
import LiveDefection, { preference, seriesPoints } from "./LiveDefection";
import type { LiveEvent, LiveProgress, LiveResult } from "./types";

const mocked = vi.mocked(api);
afterEach(() => vi.clearAllMocks());

const progress = (episode: number, over: Partial<LiveProgress> = {}): LiveProgress => ({
  type: "progress",
  episode,
  epsilon: 0.2,
  defection_rate: 0.5,
  war_share: 0.25,
  price: 0.981,
  member_payoff: 0.008,
  q: { winner: [0.05, 0.12], cover: [0.09, 0.07] },
  ...over,
});
const result = (over: Partial<LiveResult> = {}): LiveResult => ({
  type: "result",
  n: 12,
  price: 0.979,
  member_payoff: 0.008,
  defection_rate: 0.8,
  war_share: 0.6,
  alarm_rate: 0.25,
  timelines: ["DPPCC-", "CCCDPP", "PPPPPP"],
  q: { winner: [0.05, 0.12], cover: [0.09, 0.07] },
  recorded: {
    n_runs: 3,
    defection_rate: { mean: 0.78, min: 0.65, max: 0.92 },
    war_share: { mean: 0.63, min: 0.63, max: 0.63 },
    price: { mean: 0.98, min: 0.979, max: 0.981 },
    alarm_rate: { mean: 0.28, min: 0.23, max: 0.32 },
  },
  ...over,
});
/** Capture the callback so a test can feed events one at a time. */
function control() {
  let emit: (e: LiveEvent) => void = () => {};
  let finish: () => void = () => {};
  let fail: (e: Error) => void = () => {};
  let signal: AbortSignal | undefined;
  mocked.streamLiveDefection.mockImplementation((_req, on, s) => {
    emit = on;
    signal = s;
    return new Promise<void>((res, rej) => {
      finish = res;
      fail = rej;
    });
  });
  return { emit: (e: LiveEvent) => act(() => emit(e)), finish: () => act(async () => finish()), fail: (e: Error) => act(async () => fail(e)), signal: () => signal };
}

describe("seriesPoints and preference", () => {
  it("places each progress event by episode and by value, clamped to the chart", () => {
    const pts = seriesPoints([progress(150, { defection_rate: 1.4 }), progress(300, { defection_rate: 0 })], "defection_rate", 300).split(" ");
    expect(pts).toHaveLength(2);
    expect(pts[0].split(",")[1]).toBe("8.0"); // a value above 1 is drawn at the top
    expect(pts[1].split(",")[0]).toBe("292.0"); // the last episode is at the right edge
    expect(seriesPoints([], "war_share", 300)).toBe("");
  });
  it("says which action looks better", () => {
    expect(preference([0.1, 0.2])).toBe("defecting looks better");
    expect(preference([0.2, 0.1])).toBe("complying looks better");
    expect(preference([0, 0])).toBe("no preference yet");
  });
});

describe("LiveDefection", () => {
  it("explains that this is live, and starts with the project's usual setting", () => {
    render(<LiveDefection />);
    expect(screen.getByText(/runs the real learning code on the server, live/)).toBeInTheDocument();
    expect(screen.getByLabelText(/4 of 12 firms/)).toBeChecked();
    expect(screen.getByLabelText("3 tenders")).toBeChecked();
    expect(screen.getByLabelText("300")).toBeChecked();
    expect(screen.getByRole("button", { name: "Train live" })).toBeEnabled();
  });

  it("sends the chosen cartel, price-war length and number of markets", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByLabelText(/all 12 firms/));
    fireEvent.click(screen.getByLabelText("none"));
    fireEvent.click(screen.getByLabelText("500"));
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    expect(mocked.streamLiveDefection).toHaveBeenCalledWith({ punish: 0, size: 12, episodes: 500, seed: 0, alarm: true }, expect.any(Function), expect.any(AbortSignal));
    await c.finish();
  });

  it("draws the learning as it arrives and reads out the latest numbers and what the members prefer", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    expect(screen.getByRole("button", { name: "Stop" })).toBeInTheDocument();
    await c.emit({ type: "start", episodes: 300, punish: 3, size: 4 });
    await c.emit(progress(10));
    await c.emit(progress(20, { defection_rate: 0.9 }));
    expect(screen.getByTestId("defection-line").getAttribute("points")!.split(" ")).toHaveLength(2);
    expect(screen.getByText(/Market 20 of 300: exploring 20% of the time, defecting 90%, price war 25%, price paid 98.1% of the estimate/)).toBeInTheDocument();
    expect(screen.getByText("defecting looks better")).toBeInTheDocument(); // the designated winner
    expect(screen.getByText("complying looks better")).toBeInTheDocument(); // a cover member
    expect(screen.getByRole("heading", { name: "Learning..." })).toBeInTheDocument();
    await c.finish();
  });

  it("controls are locked while it runs", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    expect(screen.getByLabelText(/all 12 firms/)).toBeDisabled();
    expect(screen.getByLabelText("none")).toBeDisabled();
    expect(screen.getByRole("button", { name: "New random run" })).toBeDisabled();
    await c.finish();
    expect(screen.getByLabelText(/all 12 firms/)).toBeEnabled();
  });

  it("shows the test result beside the recorded study, with the strips", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    await c.emit(progress(300));
    await c.emit({ type: "evaluating" });
    expect(screen.getByRole("heading", { name: "Testing on fresh markets..." })).toBeInTheDocument();
    await c.emit(result());
    await c.emit({ type: "done" });
    await c.finish();
    expect(screen.getByRole("heading", { name: "Finished" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tested on 12 fresh markets" })).toBeInTheDocument();
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]).getAllByRole("cell").map((x) => x.textContent)).toEqual(["defection", "80%", "78% (65% to 92%)"]);
    expect(within(rows[3]).getAllByRole("cell").map((x) => x.textContent)).toEqual(["price paid", "97.9%", "98.0% (97.9% to 98.1%)"]);
    expect(within(rows[4]).getAllByRole("cell").map((x) => x.textContent)).toEqual(["detectors alarm", "25%", "28% (23% to 32%)"]);
    expect(screen.getAllByRole("img", { name: /Tender by tender/ })).toHaveLength(3);
    expect(screen.getByText(/runs differ a lot/)).toBeInTheDocument();
  });

  it("says so when the recorded study did not run that setting, and when the detectors were not scored", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    await c.emit(result({ recorded: null, alarm_rate: undefined }));
    await c.finish();
    expect(screen.getAllByText("not run for this setting")).toHaveLength(1);
    expect(screen.getByText("not scored")).toBeInTheDocument();
  });

  it("Stop aborts the request and lets the visitor start again", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    const signal = c.signal()!;
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Train live" })).toBeEnabled();
  });

  it("shows a server message, such as another run being in progress, and recovers", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    await c.fail(new Error("another live run is in progress; try again in a moment"));
    expect(await screen.findByText("another live run is in progress; try again in a moment")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Train live" })).toBeEnabled();
  });

  it("shows an error event from the stream, and a backend that is down in plain words", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    await c.emit({ type: "error", detail: "training broke" });
    expect(screen.getByText("training broke")).toBeInTheDocument();
    await c.fail(new Error("Internal Server Error"));
    await waitFor(() => expect(screen.getByText(/The backend is not answering/)).toBeInTheDocument());
  });

  it("a second run clears the first run's chart and result", async () => {
    const c = control();
    render(<LiveDefection />);
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    await c.emit(progress(300));
    await c.emit(result());
    await c.finish();
    fireEvent.click(screen.getByRole("button", { name: "Train live" }));
    expect(screen.queryByRole("heading", { name: /Tested on/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/Market 300 of 300/)).not.toBeInTheDocument();
    await c.finish();
  });
});
