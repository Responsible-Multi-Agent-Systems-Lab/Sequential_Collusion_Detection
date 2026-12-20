import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import App, { DEFAULT } from "./App";
import { withDefaults } from "./logic";
import { AUTO_OPEN_KEY } from "./prefs";
import * as api from "./api";
import { DETECTORS, META, makeMarket, makePolicy, makeRace, makeScores, makeScreens, makeDefection, makeRealSummary, makeRealWindow, makeRegulate } from "./test/fixtures";
import type { StreamEvent, Tour } from "./types";

const mocked = vi.mocked(api);
const N = 25;

function scoreEvents(finalAlarms: string[]): StreamEvent[] {
  const ev: StreamEvent[] = [{ type: "screens", ...makeScreens(N) }];
  for (let t = 10; t <= N; t++) ev.push({ type: "checkpoint", tenders: t, scores: makeScores(t === N ? finalAlarms : []), ms: 200 + t });
  ev.push({ type: "done", tenders: N });
  return ev;
}

const TOUR: Tour = {
  stories: [
    { id: "a", title: "First story", caption: "Caption one.", params: { mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, seed: 11 }, recorded: { outcome: "caught", alarmed_ours: ["full_signal_boosting"], first_alarm_tender: {}, final: {} } },
    { id: "b", title: "Second story", caption: "Caption two.", params: { mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, seed: 12, cartel_size: 3, cover: { infl_lo: 0 } }, recorded: { outcome: "evaded", alarmed_ours: [], first_alarm_tender: {}, final: {} } },
  ],
};

beforeEach(() => {
  localStorage.setItem(AUTO_OPEN_KEY, "0"); // the results pop-up is tested on its own below; elsewhere it would cover the desk
  mocked.getMeta.mockResolvedValue(META);
  mocked.getScoreboard.mockResolvedValue({ simulated_macro_auc: { full_signal_boosting: 0.862 }, real: null });
  mocked.getTour.mockResolvedValue(TOUR);
  mocked.getAgent.mockResolvedValue(makePolicy());
  mocked.getArmsRace.mockResolvedValue(makeRace());
  mocked.getDefection.mockResolvedValue(makeDefection());
  mocked.getRealSummary.mockResolvedValue({ available: false, data_dir: "C:/nowhere" });
  mocked.simulate.mockResolvedValue(makeMarket({ collusive: true, n: N }));
  mocked.streamScores.mockImplementation(async (_m, onEvent) => {
    scoreEvents(["full_signal_boosting", "single_null_boosting"]).forEach(onEvent);
  });
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  vi.useRealTimers();
});


function openMenu(menu: string, ...tabs: string[]) {
  fireEvent.click(screen.getByRole("button", { name: menu }));
  tabs.forEach((t) => fireEvent.click(screen.getByRole("tab", { name: t })));
}

async function openFirstTender() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "Open the first tender" }));
  await screen.findByText(/run #1/);
}

describe("App: opening", () => {
  it("shows the backend error when the metadata cannot be loaded", async () => {
    mocked.getMeta.mockRejectedValue(new Error("Internal Server Error"));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Cannot reach the backend: Internal Server Error");
  });

  it("starts empty, with no run and an instrument bench waiting", async () => {
    render(<App />);
    expect(await screen.findByRole("button", { name: "Open the first tender" })).toBeEnabled();
    expect(screen.getByText("no run yet")).toBeInTheDocument();
    expect(screen.getByText(/Instruments appear when a market is open/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  });

  it("opens a market: simulates with the default parameters, streams the scores and shows every instrument", async () => {
    await openFirstTender();
    expect(mocked.simulate).toHaveBeenCalledWith(DEFAULT);
    expect(mocked.streamScores).toHaveBeenCalledTimes(1);
    expect(screen.getByText("run #1 - cover bidding - seed 7")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /^(Full-Signal Boosting|Single-Null Boosting|Logistic Dependence|Bandit-Selected Boosting|variance_screen|benford):/ })).toHaveLength(DETECTORS.length);
    expect(screen.getByText("TENDER 1")).toBeInTheDocument();
  });

  it("shows an error when the simulation fails and stays usable", async () => {
    mocked.simulate.mockRejectedValue(new Error("cartel_size must be between 2 and n_firms"));
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Open the first tender" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cartel_size must be between 2 and n_firms");
    expect(screen.getByRole("button", { name: "Open the first tender" })).toBeEnabled();
  });

  it("reports a failed score stream on the bench", async () => {
    mocked.streamScores.mockImplementation(async (_m, onEvent) => {
      onEvent({ type: "error", detail: "model crashed" });
    });
    await openFirstTender();
    expect(await screen.findByText(/scoring stream failed: model crashed/)).toBeInTheDocument();
  });
});

describe("App: playback and instruments", () => {
  it("scrubbing to a tender shows warming up, then real scores, then the alarm stamp", async () => {
    await openFirstTender();
    const scrub = screen.getByLabelText("Tenders played");
    fireEvent.change(scrub, { target: { value: "5" } });
    const full = () => screen.getByRole("button", { name: /^Full-Signal Boosting:/ });
    expect(within(full()).getByText("warming up 5/10")).toBeInTheDocument();
    fireEvent.change(scrub, { target: { value: "12" } });
    await waitFor(() => expect(within(full()).getByText("0.100 / 0.500")).toBeInTheDocument());
    expect(within(full()).queryByText("ALARM")).not.toBeInTheDocument();
    fireEvent.change(scrub, { target: { value: String(N) } });
    await waitFor(() => expect(within(full()).getByText("ALARM")).toBeInTheDocument());
    expect(within(full()).getByText("0.900 / 0.500")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /^Logistic Dependence:/ })).queryByText("ALARM")).not.toBeInTheDocument();
    expect(screen.getByText("tender 25 / 25")).toBeInTheDocument();
  });

  const FAKE = ["requestAnimationFrame", "cancelAnimationFrame", "setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] as const;
  const played = () => Number(/tender (\d+) \/ 25/.exec(screen.getByText(/tender \d+ \/ 25/).textContent!)![1]);
  // React re-subscribes the clock between frames, so advance in small steps like a real browser would
  async function advance(ms: number) {
    for (let t = 0; t < ms; t += 250) await act(async () => { await vi.advanceTimersByTimeAsync(250); });
  }
  async function startPlaying() {
    vi.useFakeTimers({ toFake: [...FAKE] });
    render(<App />);
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    fireEvent.click(screen.getByRole("button", { name: "Open the first tender" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
  }

  it("plays one tender at a time: nothing is complete at first, then tenders complete in order", async () => {
    await startPlaying();
    expect(played()).toBe(0);
    await advance(1500);
    expect(played()).toBe(0); // still opening the first tender
    await advance(2500);
    expect(played()).toBe(1);
    await advance(7000);
    expect(played()).toBeGreaterThanOrEqual(3);
    expect(played()).toBeLessThanOrEqual(5);
  });

  it("4x plays faster than 1x, and pausing freezes the playhead", async () => {
    await startPlaying();
    await advance(6000);
    const slow = played();
    fireEvent.click(screen.getByRole("button", { name: "4x" }));
    await advance(6000);
    expect(played() - slow).toBeGreaterThan(slow); // more tenders in the same time than at 1x
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    const frozen = played();
    await advance(5000);
    expect(played()).toBe(frozen);
  });

  it("keyboard shortcuts: space, arrows, speed keys and the lens", async () => {
    await openFirstTender();
    fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument(); // it was playing, now paused
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(screen.getByText("tender 2 / 25")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(screen.getByText("tender 1 / 25")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "3" });
    expect(screen.getByRole("button", { name: "2x" })).toHaveAttribute("aria-pressed", "true");
    const lens = screen.getByRole("button", { name: /Regulator/ });
    expect(lens).toHaveAttribute("aria-pressed", "false");
    fireEvent.keyDown(window, { key: "r" });
    expect(lens).toHaveAttribute("aria-pressed", "true");
  });

  it("lets the viewer choose which regulator the lens judges, and says what it caught", async () => {
    await openFirstTender();
    fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: String(N) } });
    const choose = screen.getByLabelText("Regulator shown by the lens");
    expect(choose).toHaveValue("full_signal_boosting");
    expect(screen.queryByText(/collusive tenders caught/)).not.toBeInTheDocument(); // the lens is off
    fireEvent.keyDown(window, { key: "r" });
    // collusion is active in 13 of the 16 scored tenders (not 11, 16, 21); full_signal_boosting alarms only at tender 25
    expect(screen.getByText("Full-Signal Boosting: 1 of 13 collusive tenders caught, 0 false alarms in 3 honest tenders.")).toBeInTheDocument();
    fireEvent.change(choose, { target: { value: "logistic_dependence" } });
    expect(screen.getByText("Logistic Dependence: 0 of 13 collusive tenders caught, 0 false alarms in 3 honest tenders.")).toBeInTheDocument();
    expect(screen.getByText(/not a verdict on that tender/)).toBeInTheDocument();
  });

  it("ignores shortcuts typed into form fields and does nothing without a market", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    fireEvent.keyDown(window, { key: "r" });
    expect(screen.getByRole("button", { name: /Regulator/ })).toHaveAttribute("aria-pressed", "false");
  });

  it("clicking a published instrument opens its drawer, and Escape closes it", async () => {
    await openFirstTender();
    fireEvent.click(screen.getByRole("button", { name: /^benford:/ }));
    expect(screen.getByRole("dialog", { name: "benford" })).toBeInTheDocument();
    expect(screen.getByText(/credited to its authors/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("App: drawers and play the cartel", () => {
  it("keeps what the demo cannot show under Real tenders", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Tour, real data, arms race", "Real tenders");
    expect(screen.getByText(/Uniform-markup collusion cannot be identified/)).toBeInTheDocument();
    expect(screen.getByText(/none of our detectors beat the published coefficient-of-variation screen/)).toBeInTheDocument();
  });

  it("re-runs the market from the setup sheet with the changed parameters and keeps both runs", async () => {
    await openFirstTender();
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.change(screen.getByLabelText(/^Firms/), { target: { value: "9" } });
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    await waitFor(() => expect(mocked.simulate).toHaveBeenCalledTimes(2));
    expect(mocked.simulate.mock.calls[1][0]).toMatchObject({ n_firms: 9, mechanism: "cover_bidding" });
    await screen.findByText(/run #2/);
    expect(screen.getAllByRole("row").length).toBe(3); // header + two runs
  });

  it("a later run draws the earlier run as a ghost needle", async () => {
    await openFirstTender();
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    await screen.findByText(/run #2/);
    fireEvent.click(screen.getByRole("button", { name: /Close/ }));
    fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: String(N) } });
    await waitFor(() => expect(screen.getByRole("button", { name: /^Full-Signal Boosting:/ }).querySelector(".ghost")).not.toBeNull());
  });
});

describe("App: guided tour", () => {
  it("runs the first story at 2x, shows its caption, and moves on", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Take the guided tour" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Take the guided tour" }));
    const tour = await screen.findByLabelText("Guided tour");
    expect(within(tour).getByText("First story")).toBeInTheDocument();
    expect(within(tour).getByText("Caption one.")).toBeInTheDocument();
    expect(within(tour).getByText("tour 1 of 2")).toBeInTheDocument();
    expect(mocked.simulate).toHaveBeenCalledWith(withDefaults(TOUR.stories[0].params)); // missing optional keys become null
    expect(screen.getByRole("button", { name: "2x" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(within(tour).getByRole("button", { name: "Next story" }));
    await waitFor(() => expect(within(screen.getByLabelText("Guided tour")).getByText("Second story")).toBeInTheDocument());
    expect(mocked.simulate).toHaveBeenLastCalledWith(withDefaults(TOUR.stories[1].params));
  });

  it("opening the setup sheet during a tour story does not crash (tour files omit optional parameters)", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Take the guided tour" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Take the guided tour" }));
    await screen.findByLabelText("Guided tour");
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    expect(screen.getByRole("dialog", { name: "Cartel members" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Cost spread: random/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Cartel size: random/)).toBeInTheDocument();
  });

  it("wraps around, states the recorded outcome when the story ends, and can be ended", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Take the guided tour" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Take the guided tour" }));
    await screen.findByLabelText("Guided tour");
    fireEvent.click(screen.getByRole("button", { name: "Back" })); // from story 1 to the last
    await waitFor(() => expect(screen.getByText("Second story")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: String(N) } });
    await waitFor(() => expect(screen.getByText(/recorded outcome: evaded; alarmed at the end: none of our four/)).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "End tour" }));
    expect(screen.queryByLabelText("Guided tour")).not.toBeInTheDocument();
  });

  it("explains why the tour is missing instead of a dead button, and starts it after a retry", async () => {
    mocked.getTour.mockRejectedValue(new Error("tour.json has not been generated"));
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    expect(screen.getByRole("button", { name: "Take the guided tour" })).toBeDisabled();
    openMenu("Tour, real data, arms race", "Tour");
    const panel = screen.getByRole("tabpanel", { name: "Tour" });
    expect(within(panel).getByText("The guided tour could not be loaded.")).toBeInTheDocument();
    expect(within(panel).getByText("tour.json has not been generated")).toBeInTheDocument();
    mocked.getTour.mockResolvedValue(TOUR);
    fireEvent.click(within(panel).getByRole("button", { name: "Retry" }));
    fireEvent.click(await within(panel).findByRole("button", { name: "Start the guided tour" }));
    expect(await screen.findByText("tour 1 of 2")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("App: the cartel learns", () => {
  it("explains why when no policy has been trained, and opens the scene after a retry", async () => {
    mocked.getAgent.mockRejectedValue(new Error("agent_policy.json has not been generated"));
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Cartel members", "Learning members", "The cartel learns");
    const panel = screen.getByRole("tabpanel", { name: "The cartel learns" });
    expect(within(panel).getByText("agent_policy.json has not been generated")).toBeInTheDocument();
    expect(within(panel).getByText(/train_cartel_agent\.py/)).toBeInTheDocument();
    mocked.getAgent.mockResolvedValue(makePolicy());
    fireEvent.click(within(panel).getByRole("button", { name: "Retry" }));
    expect(await within(panel).findByRole("button", { name: "Run the learned cartel" })).toBeInTheDocument();
  });

  it("opens the scene from the masthead and closes it with Escape", async () => {
    render(<App />);
    openMenu("Cartel members", "Learning members", "The cartel learns");
    expect(screen.getByRole("dialog", { name: "Cartel members" })).toBeInTheDocument();
    expect(await screen.findByText(/68%/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("running the learned cartel simulates with the learned cover parameters, closes the scene and ends any tour", async () => {
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Take the guided tour" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Take the guided tour" }));
    await screen.findByLabelText("Guided tour");
    openMenu("Cartel members", "Learning members", "The cartel learns");
    fireEvent.click(screen.getByRole("button", { name: "Run the learned cartel" }));
    await waitFor(() => expect(mocked.simulate).toHaveBeenLastCalledWith(expect.objectContaining({ mechanism: "cover_bidding", cartel_size: 4, seed: 21, cover: { infl_lo: 0.125, infl_hi: 0.25, gap_lo: 0.125, gap_hi: 0.25 } })));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Guided tour")).not.toBeInTheDocument();
    expect(await screen.findByText(/run #2/)).toBeInTheDocument();
  });
});

describe("App: the arms race", () => {
  it("says how to create the recording when none exists", async () => {
    mocked.getArmsRace.mockRejectedValue(new Error("arms_race.json has not been generated"));
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Tour, real data, arms race", "Arms race");
    expect(within(screen.getByRole("tabpanel", { name: "Arms race" })).getByText(/run_arms_race\.py/)).toBeInTheDocument();
  });

  it("opens the arms-race drawer from the masthead and closes it with Escape", async () => {
    render(<App />);
    openMenu("Tour, real data, arms race", "Arms race");
    expect(screen.getByRole("dialog", { name: "Tour, real data, arms race" })).toBeInTheDocument();
    expect(await screen.findByText(/3 rounds, 200 tries per round/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the other scenes working alongside it", async () => {
    render(<App />);
    openMenu("Cartel members", "Learning members", "The cartel learns");
    expect(screen.getByRole("dialog", { name: "Cartel members" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    openMenu("Tour, real data, arms race", "Arms race");
    expect(screen.getByRole("dialog", { name: "Tour, real data, arms race" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Cartel members" })).not.toBeInTheDocument();
  });
});

describe("App: beat the agent", () => {
  it("opens the challenge drawer from the masthead", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Cartel members", "Non-learning members", "Beat the agent");
    expect(screen.getByRole("dialog", { name: "Cartel members" })).toBeInTheDocument();
    expect(screen.getByText(/You are the cartel/)).toBeInTheDocument();
  });
});

describe("App: be the regulator", () => {
  it("opens the regulator drawer from the masthead", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("All about the detectors studied", "Learning detectors", "Be the regulator");
    expect(screen.getByRole("dialog", { name: "All about the detectors studied" })).toBeInTheDocument();
    expect(screen.getByText(/You are the regulator/)).toBeInTheDocument();
  });
});

describe("App: the run results pop-up", () => {
  beforeEach(() => localStorage.setItem(AUTO_OPEN_KEY, "1"));
  const scrubTo = (t: number) => fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: String(t) } });
  const results = () => screen.queryByRole("dialog", { name: "Run results" });

  it("opens by itself when the run has finished playing and scoring, and not before", async () => {
    await openFirstTender();
    scrubTo(12);
    expect(results()).not.toBeInTheDocument();
    scrubTo(N);
    expect(await screen.findByRole("dialog", { name: "Run results" })).toBeInTheDocument();
    expect(screen.getByText(/of 25 tenders were scored/)).toBeInTheDocument();
  });

  it("closes on Escape, returns focus to the regulator selector, and does not reopen when the viewer scrubs back to the end", async () => {
    await openFirstTender();
    scrubTo(N);
    const dialog = await screen.findByRole("dialog", { name: "Run results" });
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(results()).not.toBeInTheDocument();
    expect(screen.getByLabelText("Regulator shown by the lens")).toHaveFocus();
    scrubTo(10);
    scrubTo(N);
    expect(results()).not.toBeInTheDocument();
  });

  it("can be opened again from the Run results button", async () => {
    await openFirstTender();
    scrubTo(N);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Run results" })).getByRole("button", { name: "Close (Esc)" }));
    expect(results()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run results" }));
    expect(results()).toBeInTheDocument();
  });

  it("stays shut when the viewer turned off Open after each run, remembers the choice, and the button still works", async () => {
    await openFirstTender();
    scrubTo(N);
    const dialog = await screen.findByRole("dialog", { name: "Run results" });
    fireEvent.click(within(dialog).getByRole("checkbox", { name: "Open after each run" }));
    expect(localStorage.getItem(AUTO_OPEN_KEY)).toBe("0");
    fireEvent.keyDown(dialog, { key: "Escape" });
    // a second run finishes without the pop-up
    fireEvent.click(screen.getByRole("button", { name: "Back to the start" }));
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.click(screen.getByRole("button", { name: /Run this market/ }));
    await screen.findByText(/run #2/);
    fireEvent.keyDown(window, { key: "Escape" });
    scrubTo(N);
    expect(results()).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run results" }));
    expect(results()).toBeInTheDocument();
  });

  it("marks the desk as touring while a story plays, and not otherwise, so the detector rail can make room for the caption", async () => {
    const { container } = render(<App />);
    expect(container.querySelector(".desk")).not.toHaveClass("touring");
    fireEvent.click(await screen.findByRole("button", { name: "Take the guided tour" }));
    await screen.findByText("First story");
    expect(container.querySelector(".desk")).toHaveClass("touring");
    fireEvent.click(screen.getByRole("button", { name: "End tour" }));
    expect(container.querySelector(".desk")).not.toHaveClass("touring");
  });

  it("does not open while a tour story plays", async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Take the guided tour" }));
    await screen.findByText("First story");
    scrubTo(N);
    expect(results()).not.toBeInTheDocument();
  });

  it("does not open in booth mode", async () => {
    window.history.pushState({}, "", "/?booth=1");
    try {
      await openFirstTender();
      scrubTo(N);
      expect(results()).not.toBeInTheDocument();
    } finally {
      window.history.pushState({}, "", "/");
    }
  });

  it("keeps a ledger of the finished runs of the session on the third tab", async () => {
    await openFirstTender();
    fireEvent.click(screen.getByRole("button", { name: "Run results" }));
    fireEvent.click(screen.getByRole("tab", { name: "Across runs" }));
    expect(screen.getByText("1 simulated run this session: 1 with collusion, 0 without.")).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Run results" }), { key: "Escape" });
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    await screen.findByText(/run #2/);
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Run results" }));
    fireEvent.click(screen.getByRole("tab", { name: "Across runs" }));
    expect(screen.getByText("2 simulated runs this session: 2 with collusion, 0 without.")).toBeInTheDocument();
  });

  it("puts a regulator picked in the table on the desk, with the lens on", async () => {
    await openFirstTender();
    scrubTo(N);
    const dialog = await screen.findByRole("dialog", { name: "Run results" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Single-Null Boosting" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Show on the desk" }));
    expect(results()).not.toBeInTheDocument();
    expect(screen.getByLabelText("Regulator shown by the lens")).toHaveValue("single_null_boosting");
    expect(screen.getByRole("button", { name: /Regulator's lens/ })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("App: all about the detectors studied", () => {
  it("opens a full-window panel whose AUCs come from the logged scoreboard, and follows it when it changes", async () => {
    mocked.getScoreboard.mockResolvedValue({ simulated_macro_auc: { full_signal_boosting: 0.9123 }, real: null });
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("All about the detectors studied");
    const panel = screen.getByRole("dialog", { name: "All about the detectors studied" });
    expect(panel).toHaveClass("wide");
    const row = (await within(panel).findByRole("rowheader", { name: "Full-Signal Boosting" })).closest("tr") as HTMLElement;
    await waitFor(() => expect(within(row).getByText("0.912")).toBeInTheDocument());
    expect(within(panel).getAllByRole("rowheader")).toHaveLength(14);
  });
});

describe("App: members who defect", () => {
  it("opens the defection study under Learning members once the recorded study has loaded", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Cartel members", "Learning members", "Members who defect");
    expect(screen.getByRole("dialog", { name: "Cartel members" })).toBeInTheDocument();
    expect(await screen.findByText(/Here no cartel is imposed/)).toBeInTheDocument();
  });

  it("says how to create the study when it has not been generated", async () => {
    mocked.getDefection.mockRejectedValue(new Error("defection.json has not been generated"));
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Cartel members", "Learning members", "Members who defect");
    const panel = screen.getByRole("tabpanel", { name: "Members who defect" });
    expect(await within(panel).findByText(/run_defection\.py/)).toBeInTheDocument();
  });
});

describe("App: the three menus", () => {
  it("puts learning and non-learning cartel members, and learning and non-learning detectors, in their own tabs", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    const names = () => screen.getAllByRole("tab").map((t) => t.textContent);
    openMenu("Cartel members");
    expect(names()).toEqual(expect.arrayContaining(["Learning members", "Non-learning members", "The cartel learns", "Members who defect"]));
    fireEvent.click(screen.getByRole("tab", { name: "Non-learning members" }));
    expect(names()).toEqual(expect.arrayContaining(["Set up a market", "Beat the agent"]));
    openMenu("All about the detectors studied");
    expect(names()).toEqual(expect.arrayContaining(["All detectors", "Learning detectors", "Non-learning detectors"]));
    fireEvent.click(screen.getByRole("tab", { name: "Learning detectors" }));
    expect(names()).toEqual(expect.arrayContaining(["The detectors", "Be the regulator"]));
  });

  it("has the guided tour, real tenders and the arms race in the third menu", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Tour, real data, arms race");
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(expect.arrayContaining(["Tour", "Real tenders", "Arms race"]));
  });

  it("lists the learning detectors and the fixed screens separately, with the logged simulated AUC", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("All about the detectors studied", "Learning detectors", "The detectors");
    const learning = screen.getByRole("tabpanel", { name: "The detectors" });
    expect(await within(learning).findByText("Bandit-Selected Boosting")).toBeInTheDocument();
    expect(within(learning).queryByText("variance_screen")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Non-learning detectors" }));
    const fixed = screen.getByRole("tabpanel", { name: "Non-learning detectors" });
    expect(within(fixed).getByText("variance_screen")).toBeInTheDocument();
    expect(within(fixed).getByText("CV screen")).toBeInTheDocument();
    expect(within(fixed).queryByText("bandit_selected_boosting")).not.toBeInTheDocument();
  });
});

describe("App: buttons that used to misbehave", () => {
  it("a failed simulation reports its own error and leaves the run on the desk untouched", async () => {
    await openFirstTender();
    mocked.simulate.mockRejectedValueOnce(new Error("cartel_size must be between 2 and n_firms"));
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("cartel_size must be between 2 and n_firms");
    expect(screen.queryByText(/The scoring stream failed/)).not.toBeInTheDocument();
    expect(screen.getByText(/run #1/)).toBeInTheDocument();
  });

  it("the run error can be dismissed", async () => {
    await openFirstTender();
    mocked.simulate.mockRejectedValueOnce(new Error("boom"));
    openMenu("Cartel members", "Non-learning members", "Set up a market");
    fireEvent.click(screen.getByRole("button", { name: "Run this market" }));
    const alert = await screen.findByRole("alert");
    fireEvent.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a failure while scoring marks only that run", async () => {
    mocked.streamScores.mockImplementation(async (_m, onEvent) => {
      onEvent({ type: "error", detail: "scorer crashed" } as never);
    });
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Open the first tender" }));
    expect(await screen.findByText(/The scoring stream failed: scorer crashed/)).toBeInTheDocument();
  });

  it("a backend that is down gets a plain explanation, a Retry button, and recovers when it comes back", async () => {
    mocked.getMeta.mockRejectedValueOnce(new Error("Internal Server Error"));
    render(<App />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/The backend is not answering/);
    expect(alert).toHaveTextContent(/uvicorn aamas_upgrade\.backend\.app:app/);
    expect(screen.getByRole("button", { name: "Open the first tender" })).toBeDisabled();
    expect(screen.getByText(/Waiting for the backend/)).toBeInTheDocument();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Open the first tender" })).toBeEnabled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("closing the regulator panel keeps its answer, and reopening it does not ask again", async () => {
    mocked.postRegulate.mockResolvedValue(makeRegulate());
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("All about the detectors studied", "Learning detectors", "Be the regulator");
    fireEvent.click(screen.getByRole("button", { name: "Run my regulator" }));
    await screen.findByText("What your regulator did");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    openMenu("All about the detectors studied", "Learning detectors", "Be the regulator");
    expect(screen.getByRole("dialog", { name: "All about the detectors studied" })).toBeInTheDocument();
    expect(screen.getByText("What your regulator did")).toBeInTheDocument();
    expect(mocked.postRegulate).toHaveBeenCalledTimes(1);
  });

  it("a request still running when the panel is closed lands in the panel, not nowhere", async () => {
    let resolve: (r: ReturnType<typeof makeRegulate>) => void = () => {};
    mocked.postRegulate.mockReturnValue(new Promise((res) => { resolve = res; }));
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("All about the detectors studied", "Learning detectors", "Be the regulator");
    fireEvent.click(screen.getByRole("button", { name: "Run my regulator" }));
    fireEvent.keyDown(window, { key: "Escape" });
    resolve(makeRegulate());
    openMenu("All about the detectors studied", "Learning detectors", "Be the regulator");
    expect(await screen.findByText("What your regulator did")).toBeInTheDocument();
    expect(mocked.postRegulate).toHaveBeenCalledTimes(1);
  });

  it("the masthead has exactly three menus, all enabled before any data has loaded", async () => {
    mocked.getTour.mockReturnValue(new Promise(() => {}));
    mocked.getAgent.mockReturnValue(new Promise(() => {}));
    mocked.getArmsRace.mockReturnValue(new Promise(() => {}));
    mocked.getDefection.mockReturnValue(new Promise(() => {}));
    render(<App />);
    const masthead = document.querySelector("header.masthead") as HTMLElement;
    const buttons = within(masthead).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Cartel members", "All about the detectors studied", "Tour, real data, arms race"]);
    buttons.forEach((b) => expect(b).toBeEnabled());
    openMenu("Tour, real data, arms race", "Arms race");
    expect(await screen.findByText("The arms race is still loading from the backend...")).toBeInTheDocument();
  });
});

describe("App: real tenders", () => {
  async function playRealWindow() {
    mocked.getRealSummary.mockResolvedValue(makeRealSummary());
    mocked.getRealWindow.mockResolvedValue(makeRealWindow("italy", 5));
    mocked.streamRealScores.mockImplementation(async (_w, onEvent) => {
      scoreEvents(["full_signal_boosting"]).forEach(onEvent);
    });
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Tour, real data, arms race", "Real tenders");
    fireEvent.click(await screen.findByRole("button", { name: "Play this window on the desk" }));
  }

  it("says the files are missing when the backend cannot find them", async () => {
    render(<App />);
    await screen.findByRole("button", { name: "Open the first tender" });
    openMenu("Tour, real data, arms race", "Real tenders");
    expect(await screen.findByText("The real-tender files were not found in C:/nowhere.")).toBeInTheDocument();
  });

  it("plays a real window on the desk: loads it, scores all its firms through the real stream, labels the firms and closes the menu", async () => {
    await playRealWindow();
    await waitFor(() => expect(mocked.getRealWindow).toHaveBeenCalledWith("italy", 5)); // the most labelled-collusive window
    expect(await screen.findByText("run #1 - real italy - seed 5")).toBeInTheDocument();
    expect(mocked.streamRealScores).toHaveBeenCalledTimes(1);
    expect(mocked.streamScores).not.toHaveBeenCalled();
    expect(mocked.simulate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getAllByText("#12").length).toBeGreaterThan(0);
    expect(screen.getAllByText("others (130)").length).toBeGreaterThan(0);
  });

  it("does not offer Why this score for a real window, and says why", async () => {
    await playRealWindow();
    await screen.findByText("run #1 - real italy - seed 5");
    fireEvent.change(screen.getByLabelText("Tenders played"), { target: { value: String(N) } });
    fireEvent.click(await screen.findByRole("button", { name: /^Full-Signal Boosting:/ }));
    expect(screen.getByText(/not offered for real windows/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Why this score?" })).not.toBeInTheDocument();
  });

  it("a window that fails to load reports its own error and leaves the run on the desk alone", async () => {
    mocked.getRealSummary.mockResolvedValue(makeRealSummary());
    mocked.getRealWindow.mockRejectedValue(new Error("the real-tender files were not found"));
    await openFirstTender();
    openMenu("Tour, real data, arms race", "Real tenders");
    fireEvent.click(screen.getByRole("button", { name: "Play this window on the desk" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("the real-tender files were not found");
    expect(screen.queryByText(/The scoring stream failed/)).not.toBeInTheDocument();
    expect(screen.getByText(/run #1/)).toBeInTheDocument();
  });
});
