import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { buildBeats } from "./choreography";
import Stage, { geometry, H, niceTicks, W } from "./Stage";
import { tenderVerdicts } from "./metrics";
import { makeRun } from "./test/fixtures";

describe("geometry", () => {
  const run = makeRun({ withScores: false }); // ratios 1.00 to 1.31 across tenders
  const g = geometry(run);
  it("puts higher ratios higher on the screen and always includes the estimate (1.00)", () => {
    expect(g.lo).toBeLessThanOrEqual(1);
    expect(g.hi).toBeGreaterThan(1.3);
    expect(g.yRatio(1.2)).toBeLessThan(g.yRatio(1.0));
    expect(g.yRatio(g.hi)).toBeGreaterThan(0);
    expect(g.yRatio(g.lo)).toBeLessThan(H);
  });
  it("spaces lanes and history columns inside the drawing", () => {
    expect(g.yLane(0)).toBeLessThan(g.yLane(7));
    expect(g.xHist(0)).toBeLessThan(g.xHist(24));
    expect(g.xHist(24)).toBeLessThan(W);
    expect(g.xTable(1)).toBeLessThan(g.xTable(6));
  });
});

describe("niceTicks", () => {
  it("steps by a readable amount and stays in range", () => {
    const t = niceTicks(0.84, 1.31);
    expect(t[0]).toBeGreaterThanOrEqual(0.84);
    expect(t.at(-1)!).toBeLessThanOrEqual(1.31);
    expect(t).toContain(1);
    expect(new Set(t.map((x) => Math.round((x - t[0]) * 1000) % 50)).size).toBeLessThanOrEqual(2);
  });
});

// `alarms` gives the run scores in which those detectors alarm before the last tender; without it the run has no scores
function renderStage(opts: { elapsed?: number; animating?: boolean; playhead?: number; lens?: boolean; pinned?: number | null; collusive?: boolean; alarms?: string[] } = {}) {
  const run = makeRun({ withScores: opts.alarms !== undefined, earlyAlarms: opts.alarms, collusive: opts.collusive });
  const playhead = opts.playhead ?? 0;
  const beats = opts.animating === false ? null : buildBeats(run.market.bids[playhead], run.market.estimate[playhead], run.market.winners[playhead], 1);
  const onPin = vi.fn();
  const view = render(<Stage run={run} playhead={playhead} elapsed={opts.elapsed ?? 0} beats={beats} lens={opts.lens ?? false} verdicts={opts.lens ? tenderVerdicts(run, "full_signal_boosting") : null} pinnedFirm={opts.pinned ?? null} reduced={false} onPinFirm={onPin} />);
  return { run, beats, onPin, view, svg: view.container.querySelector("svg")! };
}

describe("Stage", () => {
  it("posts the tender number and estimate first, with no envelopes yet", () => {
    const { svg } = renderStage({ elapsed: 150 });
    expect(screen.getByText("TENDER 1")).toBeInTheDocument();
    expect(screen.getByText(/estimate 100\.0/)).toBeInTheDocument();
    expect(svg.querySelectorAll("polyline")).toHaveLength(0); // envelope flaps
  });

  it("sends one sealed envelope per bidding firm and none for the firm that did not bid", () => {
    const { beats, svg } = renderStage({ elapsed: 0 });
    const mid = beats!.flights[6].launchAt + 100; // all seven have launched and are still flying
    renderStage({ elapsed: mid });
    const flying = document.querySelectorAll("svg polyline");
    expect(flying.length).toBe(7); // 8 firms, F8 sent nothing
    expect(svg).toBeTruthy();
  });

  it("opens the bids, shows ratios and ranks, and rings the winner after ranking", () => {
    const run = makeRun({ withScores: false });
    const beats = buildBeats(run.market.bids[0], run.market.estimate[0], run.market.winners[0], 1);
    const { container, unmount } = render(<Stage run={run} playhead={0} elapsed={beats.winnerAt - 5} beats={beats} lens={false} verdicts={null} pinnedFirm={null} reduced={false} onPinFirm={() => {}} />);
    expect(screen.getByText("1.000")).toBeInTheDocument(); // firm 1 bid 100 on an estimate of 100
    expect(container.querySelectorAll("circle[stroke='var(--stamp)']")).toHaveLength(0);
    unmount();
    render(<Stage run={run} playhead={0} elapsed={beats.winnerAt + 200} beats={beats} lens={false} verdicts={null} pinnedFirm={null} reduced={false} onPinFirm={() => {}} />);
    expect(screen.getByText("#1")).toBeInTheDocument();
    expect(document.querySelectorAll("circle[stroke='var(--stamp)']")).toHaveLength(1);
  });

  it("draws the history of completed tenders only", () => {
    const { svg } = renderStage({ animating: false, playhead: 3 });
    expect(svg.querySelectorAll("circle").length).toBeGreaterThanOrEqual(3 * 7);
    expect(screen.queryByText("TENDER 1")).not.toBeInTheDocument();
  });

  it("tints the cartel's lanes and shades their tenders only when the lens is on", () => {
    const off = renderStage({ animating: false, playhead: 6, lens: false });
    expect(off.svg.querySelectorAll("svg > g > line[stroke='var(--stamp)']")).toHaveLength(0);
    off.view.unmount();
    const on = renderStage({ animating: false, playhead: 6, lens: true });
    expect(on.svg.querySelectorAll("svg > g > line[stroke='var(--stamp)']").length).toBeGreaterThan(0);
    expect(on.svg.querySelectorAll("circle[fill='var(--stamp)']").length).toBeGreaterThan(0);
  });

  const bandsOf = (svg: SVGSVGElement) => [...svg.querySelectorAll("rect.truth-band")].map((b) => `${b.getAttribute("class")!.split(" ")[1]} ${b.getAttribute("fill")}`);

  it("draws one hatched band per run of tenders with the same verdict, only when the lens is on", () => {
    const off = renderStage({ animating: false, playhead: 15, lens: false, alarms: ["full_signal_boosting"] });
    expect(bandsOf(off.svg)).toEqual([]);
    off.view.unmount();
    // collusion is active except in tenders 1, 6, 11; full_signal_boosting alarms from tender 10 on
    const on = renderStage({ animating: false, playhead: 15, lens: true, alarms: ["full_signal_boosting"] });
    expect(bandsOf(on.svg)).toEqual([
      "verdict-warmup url(#hatch-warmup)", // tenders 2 to 5, before any score
      "verdict-warmup url(#hatch-warmup)", // 7 to 9
      "verdict-caught url(#hatch-caught)", // 10
      "verdict-false_alarm url(#hatch-false-alarm)", // 11: an alarm while no collusion is active
      "verdict-caught url(#hatch-caught)", // 12 to 15
    ]);
  });

  it("keeps a missed tender red: active collusion with no alarm", () => {
    const on = renderStage({ animating: false, playhead: 12, lens: true, alarms: [] });
    expect(bandsOf(on.svg).slice(2)).toEqual(["verdict-missed url(#collusion-hatch)", "verdict-missed url(#collusion-hatch)"]); // tenders 10 and 12
  });

  it("draws no band in an honest market where the regulator stayed quiet", () => {
    const on = renderStage({ animating: false, playhead: 15, lens: true, collusive: false, alarms: [] });
    expect(bandsOf(on.svg)).toEqual([]);
  });

  it("pins a firm when its lane label is clicked and shows its thread", () => {
    const { onPin, svg } = renderStage({ animating: false, playhead: 5, pinned: 2 });
    fireEvent.click(screen.getByText("F3"));
    expect(onPin).toHaveBeenCalledWith(2);
    expect(svg.querySelectorAll("polyline")).toHaveLength(1); // the pinned firm's thread
  });

  it("shows a tooltip with the bid, ratio and rank on hover", () => {
    const run = makeRun({ withScores: false });
    const beats = buildBeats(run.market.bids[0], run.market.estimate[0], run.market.winners[0], 1);
    const { container } = render(<Stage run={run} playhead={0} elapsed={beats.winnerAt + 50} beats={beats} lens={false} verdicts={null} pinnedFirm={null} reduced={false} onPinFirm={() => {}} />);
    const dot = container.querySelector("g[transform] circle")!;
    fireEvent.mouseMove(dot.parentElement!.parentElement!, { clientX: 10, clientY: 10 });
    expect(screen.getByRole("status")).toHaveTextContent(/rank \d+ of 7/);
  });
});
