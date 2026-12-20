import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api");

import * as api from "./api";
import LiveRace, { raceSeries, roundSentence } from "./LiveRace";
import type { RaceLearning, LiveRaceRound, RaceEvent } from "./types";

const mocked = vi.mocked(api);
afterEach(() => vi.clearAllMocks());

const round = (n: number, over: Partial<LiveRaceRound> = {}): LiveRaceRound => ({
  type: "round",
  round: n,
  best_arm: { inflation: 0.25, gap: 0.25 },
  examples_added: 96,
  before: { learned_cartel_evasion: 0.75, default_cartel_evasion: 0.2, honest_no_alarm: 0.95 },
  after: { learned_cartel_evasion: 0.6, default_cartel_evasion: 0.05, honest_no_alarm: 0.85 },
  ...over,
});
const learning = (done: number, over: Partial<RaceLearning> = {}): RaceLearning => ({
  type: "learning",
  round: 1,
  tries_done: done,
  tries: 96,
  evasion_so_far: 0.3,
  best_arm: { inflation: 0.15, gap: 0.25 },
  settings_tried: 25,
  ...over,
});
const START: RaceEvent = {
  type: "start",
  rounds: 3,
  tries: 96,
  batch: 12,
  heldout: 24,
  arms: 25,
  recorded: { n_runs: 5, evasion_vs_original: 0.67, evasion_after_last_update: 0.43, default_after_last: 0.08, honest_quiet_last: 0.68 },
};
function control() {
  let emit: (e: RaceEvent) => void = () => {};
  let finish: () => void = () => {};
  let fail: (e: Error) => void = () => {};
  let signal: AbortSignal | undefined;
  mocked.streamLiveRace.mockImplementation((_req, on, s) => {
    emit = on;
    signal = s;
    return new Promise<void>((res, rej) => {
      finish = res;
      fail = rej;
    });
  });
  return { emit: (e: RaceEvent) => act(() => emit(e)), finish: () => act(async () => finish()), fail: (e: Error) => act(async () => fail(e)), signal: () => signal };
}

describe("raceSeries and roundSentence", () => {
  it("draws four series with one value per finished round", () => {
    const s = raceSeries([round(1), round(2, { after: { learned_cartel_evasion: 0.4, default_cartel_evasion: 0.1, honest_no_alarm: 0.8 } })]);
    expect(s.map((x) => x.key)).toEqual(["before", "after", "default", "honest"]);
    expect(s[1].values).toEqual([0.6, 0.4]);
    expect(s[3].values).toEqual([0.85, 0.8]);
  });

  it("says whether evasion fell, rose or stayed, without claiming more than the numbers", () => {
    expect(roundSentence(round(1))).toBe("Round 1: the cartel's best setting (winner inflation up to 25%, cover gap up to 25%) evaded 75% of the held-out markets; after the regulator retrained on this round's 96 markets it evaded 60%, so evasion fell. Honest markets with no alarm: 95% before, 85% after.");
    expect(roundSentence(round(2, { after: { learned_cartel_evasion: 0.8, default_cartel_evasion: 0, honest_no_alarm: 0.9 } }))).toContain("so evasion rose");
    expect(roundSentence(round(3, { after: { learned_cartel_evasion: 0.75, default_cartel_evasion: 0, honest_no_alarm: 0.9 } }))).toContain("evaded the same share, so evasion did not change");
  });
});

describe("LiveRace", () => {
  it("explains the race, states how it differs from the recorded one, and starts with 3 rounds of 96 tries", () => {
    render(<LiveRace />);
    expect(screen.getByText(/Run a small arms race yourself/)).toBeInTheDocument();
    expect(screen.getByText(/tries 12 settings at a time, with fewer tries and held-out markets than the recorded race/)).toBeInTheDocument();
    expect(screen.getByText(/about 20 points of uncertainty \(95%\)/)).toBeInTheDocument();
    expect(screen.getByLabelText("3")).toBeChecked();
    expect(screen.getByLabelText("96")).toBeChecked();
  });

  it("sends the chosen rounds, tries and race number", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByLabelText("4"));
    fireEvent.click(screen.getByLabelText("144"));
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    expect(mocked.streamLiveRace).toHaveBeenCalledWith({ rounds: 4, tries: 144, heldout: 24, seed: 0 }, expect.any(Function), expect.any(AbortSignal));
    await c.finish();
  });

  it("shows what the cartel is doing, then that the regulator is retraining, then the round's result on the chart", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    expect(screen.getByText(/Fitting the regulator/)).toBeInTheDocument();
    await c.emit(START);
    await c.emit({ type: "round_start", round: 1 });
    await c.emit(learning(48));
    expect(screen.getByText(/Round 1: 48 of 96 tries, 25 of 25 settings tried, 30% of tries slipped past all four detectors; best setting so far: winner inflation up to 15%, cover gap up to 25%/)).toBeInTheDocument();
    await c.emit({ type: "retraining", round: 1 });
    expect(screen.getByText("Round 1: the regulator is retraining on the cartel's markets")).toBeInTheDocument();
    await c.emit(round(1));
    expect(screen.getByTestId("race-before").getAttribute("points")!.split(" ")).toHaveLength(1);
    expect(screen.getByText(/Round 1: the cartel's best setting/)).toBeInTheDocument();
    await c.emit({ type: "round_start", round: 2 });
    await c.emit(round(2));
    expect(screen.getByTestId("race-after").getAttribute("points")!.split(" ")).toHaveLength(2);
    await c.finish();
  });

  it("at the end it sets the race beside the recorded one and says one race is a small sample", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    await c.emit(START);
    await c.emit(round(1));
    await c.emit({ type: "done" });
    await c.finish();
    expect(screen.getByRole("heading", { name: "Finished" })).toBeInTheDocument();
    expect(screen.getByText(/recorded race \(5 runs on the original grid, 250 tries a round\) averaged 67% cartel evasion against the original regulator and 43% after its last retraining, with the default cartel at 8% and 68% of honest markets with no alarm/)).toBeInTheDocument();
    expect(screen.getByText(/One live race is a small sample/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Race live" })).toBeEnabled();
  });

  it("works without a recorded reference", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    await c.emit({ ...START, recorded: null } as RaceEvent);
    await c.emit(round(1));
    await c.emit({ type: "done" });
    await c.finish();
    expect(screen.queryByText(/The recorded race/)).not.toBeInTheDocument();
    expect(screen.getByText(/One live race is a small sample/)).toBeInTheDocument();
  });

  it("locks the controls while racing, and Stop aborts and unlocks", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    expect(screen.getByLabelText("4")).toBeDisabled();
    expect(screen.getByRole("button", { name: "New random race" })).toBeDisabled();
    const signal = c.signal()!;
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(signal.aborted).toBe(true);
    expect(screen.getByRole("button", { name: "Race live" })).toBeEnabled();
    expect(screen.getByLabelText("4")).toBeEnabled();
  });

  it("shows the server's message when another run is in progress, and a stream error event", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    await c.fail(new Error("another live run is in progress; try again in a moment"));
    expect(await screen.findByText("another live run is in progress; try again in a moment")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    await c.emit({ type: "error", detail: "worker died" });
    expect(screen.getByText("worker died")).toBeInTheDocument();
    await c.finish();
  });

  it("a new race clears the last one's chart and rounds", async () => {
    const c = control();
    render(<LiveRace />);
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    await c.emit(round(1));
    await c.emit({ type: "done" });
    await c.finish();
    fireEvent.click(screen.getByRole("button", { name: "Race live" }));
    expect(screen.queryByText(/Round 1: the cartel's best setting/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("img", { name: /live race/ })).getByTestId("race-before").getAttribute("points")).toBe("");
    await c.finish();
  });
});
