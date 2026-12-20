import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { getAgent, getArmsRace, getDefection, getMeta, getRealSummary, getRealWindow, getScoreboard, getTour, simulate, streamRealScores, streamScores } from "./api";
import AgentScene from "./AgentScene";
import ArmsRace from "./ArmsRace";
import Challenge from "./Challenge";
import Defection from "./Defection";
import Explain from "./Explain";
import LiveDefection from "./LiveDefection";
import LiveRace from "./LiveRace";
import Regulate from "./Regulate";
import AllDetectors from "./AllDetectors";
import DetectorsPanel from "./DetectorsPanel";
import RealTenders from "./RealTenders";
import Tabs from "./Tabs";
import Bench from "./Bench";
import { buildBeats } from "./choreography";
import { AlarmStrip, Tape, Transport } from "./Dock";
import { AboutBody, DetectorDetail, Drawer, SetupSheet } from "./Drawers";
import Evidence from "./Evidence";
import LensBar from "./LensBar";
import { readAutoOpen, writeAutoOpen } from "./prefs";
import ResultsDialog from "./ResultsDialog";
import { detectorTitle, friendlyError, withDefaults } from "./logic";
import { runRecord, tenderVerdicts, type LedgerEntry } from "./metrics";
import Stage from "./Stage";
import { currentRun, ghostRun, initialState, reducer, SPEEDS } from "./store";
import Unavailable from "./Unavailable";
import { useLoad, valueOf } from "./useLoad";
import type { RealWindow, Run, SimParams, StreamEvent } from "./types";

export const DEFAULT: SimParams = { mechanism: "cover_bidding", n_firms: 12, n_tenders: 30, cost_spread: null, seed: 7, cartel_size: null, cover: null };
const IDLE_ATTRACT_MS = 45_000;
const IDLE_RESET_MS = 90_000;
const TOUR_PAUSE_MS = 8_000;

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!q) return;
    const f = () => setReduced(q.matches);
    q.addEventListener("change", f);
    return () => q.removeEventListener("change", f);
  }, []);
  return reduced;
}

export default function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [metaL, reloadMeta] = useLoad(getMeta);
  const [scoreL, reloadScore] = useLoad(getScoreboard);
  const [tourL, reloadTour] = useLoad(getTour);
  const [policyL, reloadPolicy] = useLoad(getAgent);
  const [raceL, reloadRace] = useLoad(getArmsRace);
  const [defL, reloadDef] = useLoad(getDefection);
  const [realL, reloadReal] = useLoad(getRealSummary);
  const meta = valueOf(metaL);
  const scoreboard = valueOf(scoreL);
  const tour = valueOf(tourL);
  const policy = valueOf(policyL);
  const race = valueOf(raceL);
  const defection = valueOf(defL);
  const retryAll = () => {
    reloadMeta();
    reloadScore();
    reloadTour();
    reloadPolicy();
    reloadRace();
    reloadDef();
    reloadReal();
  };
  const [params, setParams] = useState<SimParams>(DEFAULT);
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const tab = (key: string, def: string) => ({ active: tabs[key] ?? def, onChange: (id: string) => setTabs((t) => ({ ...t, [key]: id })) });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const reduced = usePrefersReducedMotion();
  const booth = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("booth") === "1";
  const nextId = useRef(1);
  const abort = useRef<AbortController | null>(null);
  const elapsedRef = useRef(0);
  const speedRef = useRef(state.speed);
  const lastInput = useRef(Date.now());
  const loopTour = useRef(false);
  const regulatorRef = useRef<HTMLSelectElement>(null);
  const [autoOpen, setAutoOpen] = useState(readAutoOpen);
  const [resultsFor, setResultsFor] = useState<number | null>(null); // the run whose results are open
  const resultsHandled = useRef<Set<number>>(new Set()); // runs that have already had their one chance to open the results

  const run = currentRun(state);
  const ghost = ghostRun(state);
  const n = run?.market.n_tenders ?? 0;
  const speed = reduced ? 4 : state.speed;

  /** Open a market on the desk and stream its detector scores. An error before the market exists touches no run. */
  const openMarket = useCallback(
    async (load: () => Promise<{ params: SimParams; market: Run["market"]; stream: (on: (e: StreamEvent) => void, signal: AbortSignal) => Promise<void> }>) => {
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setBusy(true);
      setError("");
      let runId: number | null = null;
      try {
        const { params: p, market, stream } = await load();
        if (controller.signal.aborted) return;
        const id = nextId.current++;
        runId = id;
        const fresh: Run = { id, params: p, market, screens: null, scores: {}, ms: {}, done: false, error: null };
        elapsedRef.current = 0;
        setElapsed(0);
        dispatch({ type: "runStarted", run: fresh });
        setBusy(false);
        const onEvent = (e: StreamEvent) => {
          if (e.type === "screens") dispatch({ type: "screens", runId: id, screens: { screens: e.screens, cv_rank: e.cv_rank } });
          else if (e.type === "checkpoint") dispatch({ type: "checkpoint", runId: id, tenders: e.tenders, scores: e.scores, ms: e.ms });
          else if (e.type === "done") dispatch({ type: "streamDone", runId: id });
          else dispatch({ type: "streamError", runId: id, detail: e.detail });
        };
        await stream(onEvent, controller.signal);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        const msg = friendlyError((e as Error).message);
        setBusy(false);
        if (runId !== null) dispatch({ type: "streamError", runId, detail: msg });
        else setError(msg);
      }
    },
    [],
  );

  const startRun = useCallback(
    (p: SimParams) =>
      openMarket(async () => {
        const market = await simulate(p);
        return { params: p, market, stream: (on, signal) => streamScores(market, on, signal) };
      }),
    [openMarket],
  );

  const startRealRun = useCallback(
    (country: string, start: number) =>
      openMarket(async () => {
        const w: RealWindow = await getRealWindow(country, start);
        const p: SimParams = { mechanism: `real_${country}`, n_firms: w.market.n_firms, n_tenders: w.market.n_tenders, cost_spread: null, seed: start, cartel_size: null, cover: null };
        return { params: p, market: w.market, stream: (on, signal) => streamRealScores(w, on, signal) };
      }),
    [openMarket],
  );

  const effectiveBeats = useMemo(
    () => (run && state.playhead < n ? buildBeats(run.market.bids[state.playhead], run.market.estimate[state.playhead], run.market.winners[state.playhead], speed) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [run?.id, state.playhead, speed, n],
  );
  const animating = !!effectiveBeats && (state.playing || elapsed > 0);

  // the playback clock: one tender at a time
  useEffect(() => {
    if (!state.playing || !effectiveBeats) return;
    if (speedRef.current !== speed) {
      elapsedRef.current = (elapsedRef.current * speedRef.current) / speed;
      speedRef.current = speed;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      elapsedRef.current += now - last;
      last = now;
      if (elapsedRef.current >= effectiveBeats.duration) {
        elapsedRef.current = 0;
        setElapsed(0);
        dispatch({ type: "tenderCompleted" });
        return;
      }
      setElapsed(elapsedRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state.playing, effectiveBeats, speed]);

  const stepTo = (value: number) => {
    elapsedRef.current = 0;
    setElapsed(0);
    dispatch({ type: "setPlayhead", value });
  };
  const step = (delta: number) => {
    if (delta > 0 && run && state.playhead < n) {
      elapsedRef.current = 0;
      setElapsed(0);
      dispatch({ type: "tenderCompleted" });
      dispatch({ type: "pause" });
    } else if (delta < 0) stepTo(state.playhead - 1);
  };
  const play = () => {
    if (state.playhead >= n) stepTo(0);
    dispatch({ type: "play" });
  };

  // tour
  const runStory = useCallback(
    (index: number) => {
      if (!tour) return;
      const story = tour.stories[((index % tour.stories.length) + tour.stories.length) % tour.stories.length];
      dispatch({ type: "tour", index: ((index % tour.stories.length) + tour.stories.length) % tour.stories.length });
      dispatch({ type: "drawer", drawer: null });
      dispatch({ type: "setSpeed", value: 2 });
      const params = withDefaults(story.params);
      setParams(params);
      void startRun(params);
    },
    [tour, startRun],
  );
  const story = tour && state.tourIndex !== null ? tour.stories[state.tourIndex] : null;
  const storyDone = !!run && state.playhead >= n && !state.playing && run.done;

  // the results open once, when a run has played to its last tender and its scores are all in; never during a tour or in booth mode
  const finished = !!run && run.done && !run.error && state.playhead >= n && !state.playing;
  useEffect(() => {
    if (!run || !finished || resultsHandled.current.has(run.id)) return;
    resultsHandled.current.add(run.id);
    if (autoOpen && !booth && state.tourIndex === null) setResultsFor(run.id);
  }, [run, finished, autoOpen, booth, state.tourIndex]);
  const closeResults = () => {
    setResultsFor(null);
    regulatorRef.current?.focus();
  };

  // booth mode: attract loop after idle, full reset after longer idle
  useEffect(() => {
    if (!booth) return;
    const bump = () => {
      lastInput.current = Date.now();
      if (loopTour.current) loopTour.current = false;
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"];
    events.forEach((e) => window.addEventListener(e, bump));
    const id = window.setInterval(() => {
      const idle = Date.now() - lastInput.current;
      if (idle > IDLE_RESET_MS && !loopTour.current && state.tourIndex === null && run) window.location.reload();
      else if (idle > IDLE_ATTRACT_MS && state.tourIndex === null && tour) {
        loopTour.current = true;
        runStory(0);
      }
    }, 1000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(id);
    };
  }, [booth, tour, run, state.tourIndex, runStory]);
  useEffect(() => {
    if (!loopTour.current || !storyDone || state.tourIndex === null) return;
    const id = window.setTimeout(() => runStory(state.tourIndex! + 1), TOUR_PAUSE_MS);
    return () => window.clearTimeout(id);
  }, [storyDone, state.tourIndex, runStory]);

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (["INPUT", "SELECT", "TEXTAREA"].includes(el.tagName) && e.key !== "Escape") return;
      if (e.key === "Escape") {
        if (state.drawer) dispatch({ type: "drawer", drawer: null });
        else if (state.tourIndex !== null) dispatch({ type: "tour", index: null });
      } else if (!run) return;
      else if (e.key === " " && el.tagName !== "BUTTON") {
        e.preventDefault();
        if (state.playing) dispatch({ type: "pause" });
        else play();
      } else if (e.key === "ArrowRight") step(1);
      else if (e.key === "ArrowLeft") step(-1);
      else if (["1", "2", "3", "4"].includes(e.key)) dispatch({ type: "setSpeed", value: SPEEDS[Number(e.key) - 1] });
      else if (e.key === "r" || e.key === "R") dispatch({ type: "toggleLens" });
      else if (e.key === "f" || e.key === "F") void document.documentElement.requestFullscreen?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const shownT = animating && effectiveBeats && elapsed >= effectiveBeats.evalAt ? state.playhead + 1 : state.playhead;
  const tapeTo = animating && effectiveBeats && elapsed >= effectiveBeats.winnerAt ? state.playhead + 1 : state.playhead;
  const evidenceIndex = animating && effectiveBeats ? (elapsed >= effectiveBeats.evidenceAt ? state.playhead : state.playhead > 0 ? state.playhead - 1 : null) : state.playhead > 0 ? state.playhead - 1 : null;
  const evidenceProgress = animating && effectiveBeats && elapsed >= effectiveBeats.evidenceAt ? Math.min((elapsed - effectiveBeats.evidenceAt) / Math.max(effectiveBeats.evalAt - effectiveBeats.evidenceAt, 1), 1) : 1;
  // the two slow scenes stay mounted once opened, so closing the panel never throws away a running request or its answer
  const seen = useRef<Set<string>>(new Set());
  const openKind = state.drawer?.kind;
  if (openKind === "cartel" || openKind === "detectors" || openKind === "evidence") seen.current.add(openKind);
  const openMenu = (kind: "cartel" | "detectors" | "evidence", to: Record<string, string> = {}) => {
    if (Object.keys(to).length) setTabs((t) => ({ ...t, ...to }));
    dispatch({ type: "drawer", drawer: { kind } });
  };
  const closeMenu = () => dispatch({ type: "drawer", drawer: null });
  const isReal = !!run && run.params.mechanism.startsWith("real_");
  // every finished simulated run joins the session ledger once; real windows are left out, their labels being the source's
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const ledgered = useRef<Set<number>>(new Set());
  useEffect(() => {
    if (!run || !run.done || run.error || isReal || ledgered.current.has(run.id)) return;
    ledgered.current.add(run.id);
    setLedger((l) => [...l, { id: run.id, record: runRecord(run) }]);
  }, [run, isReal]);
  const verdicts = useMemo(() => (run && state.lens ? tenderVerdicts(run, state.regulator) : null), [run, state.lens, state.regulator]);
  const openDetector = (name: string) => dispatch({ type: "drawer", drawer: { kind: "detector", name } });

  return (
    <>
      <p className="too-small">The Auction Desk needs a window at least 1280 by 720 pixels. Enlarge the window or zoom out.</p>
      <div className={`desk ${booth ? "booth" : ""} ${story ? "touring" : ""}`}>
        <header className="masthead">
          <h1>
            The Auction Desk
            <small>sealed bids in, detectors out: a bid-rigging testbed</small>
          </h1>
          <span className="runtag" aria-live="off">{run ? `run #${run.id} - ${run.params.mechanism.replace("_", " ")} - seed ${run.params.seed}` : "no run yet"}</span>
          <span className="grow" />
          <button type="button" className="tab-btn" onClick={() => openMenu("cartel")}>Cartel members</button>
          <button type="button" className="tab-btn" onClick={() => openMenu("detectors")}>All about the detectors studied</button>
          <button type="button" className="tab-btn" onClick={() => openMenu("evidence")}>Tour, real data, arms race</button>
        </header>
        <div className="notices">
          {metaL.status === "failed" && (
            <div className="error" role="alert">
              {friendlyError(`Cannot reach the backend: ${metaL.error}`)}
              <button type="button" onClick={retryAll}>Retry</button>
            </div>
          )}
          {error && (
            <div className="error" role="alert">
              {error}
              <button type="button" onClick={() => setError("")}>Dismiss</button>
            </div>
          )}
        {story && (
          <section className="tourbar" aria-label="Guided tour">
            <div>
              <div className="step">{`tour ${state.tourIndex! + 1} of ${tour!.stories.length}`}</div>
              <h3>{story.title}</h3>
            </div>
            <div>
              <p>{story.caption}</p>
              <div className="rec">
                {storyDone ? `recorded outcome: ${story.recorded.outcome}; alarmed at the end: ${story.recorded.alarmed_ours.length ? story.recorded.alarmed_ours.map(detectorTitle).join(", ") : "none of our four"}` : "playing at 2x..."}
              </div>
            </div>
            <div className="row2">
              <button type="button" className="btn" onClick={() => runStory(state.tourIndex! - 1)}>Back</button>
              <button type="button" className="btn primary" onClick={() => runStory(state.tourIndex! + 1)}>Next story</button>
              <button type="button" className="btn" onClick={() => { loopTour.current = false; dispatch({ type: "tour", index: null }); }}>End tour</button>
            </div>
          </section>
        )}

        </div>
        <main className="floor">
          <div className="stage-wrap">
            {run ? (
              <>
                <Stage run={run} playhead={state.playhead} elapsed={elapsed} beats={animating ? effectiveBeats : null} lens={state.lens} verdicts={verdicts} pinnedFirm={state.pinnedFirm} reduced={reduced} onPinFirm={(f) => dispatch({ type: "pinFirm", firm: f })} />
                {state.lens && <LensBar run={run} regulator={state.regulator} playhead={state.playhead} />}
              </>
            ) : (
              <div className="empty">
                <h2>No tender is open.</h2>
                <p>Firms place sealed bids against a public estimate. Open one market and watch each bid arrive, get opened and ranked, and then watch every detector take the tender in and answer.</p>
                <button type="button" className="btn primary" disabled={!meta || busy} onClick={() => void startRun(params)}>
                  {busy ? "Opening the tender..." : "Open the first tender"}
                </button>{" "}
                <button type="button" className="btn" disabled={!meta} onClick={() => openMenu("cartel", { cartel_group: "non", cartel_non: "setup" })}>Choose the market</button>{" "}
                <button type="button" className="btn" disabled={!tour} onClick={() => runStory(0)}>Take the guided tour</button>
                {!meta && <p className="notice">{metaL.status === "failed" ? "Waiting for the backend: see the message above and press Retry." : "Connecting to the backend..."}</p>}
              </div>
            )}
          </div>
          {run && meta && <Bench run={run} detectors={meta.detectors} t={shownT} ghost={ghost} onOpen={openDetector} />}
          {!run && <aside className="bench" aria-label="Detector bench"><h2>Detector bench</h2><p className="notice">Instruments appear when a market is open.</p></aside>}
        </main>

        <footer className="foot">
          <Transport run={run} playhead={state.playhead} playing={state.playing} speed={state.speed} lens={state.lens} verdicts={verdicts} detectors={meta?.detectors ?? []} regulator={state.regulator} onRegulator={(name) => dispatch({ type: "setRegulator", name })} regulatorRef={regulatorRef} resultsReady={!!run && run.done && !run.error} onResults={() => run && setResultsFor(run.id)} onPlay={play} onPause={() => dispatch({ type: "pause" })} onStep={step} onScrub={stepTo} onSpeed={(s) => dispatch({ type: "setSpeed", value: s })} onLens={() => dispatch({ type: "toggleLens" })} />
          {run && <Evidence run={run} index={evidenceIndex} progress={evidenceProgress} />}
          <Tape run={run} upTo={tapeTo} verdicts={verdicts} />
          {run && meta && <AlarmStrip run={run} detectors={meta.detectors} playhead={shownT} verdicts={verdicts} onJump={stepTo} />}
        </footer>

        {run && meta && resultsFor === run.id && (
          <ResultsDialog
            run={run}
            detectors={meta.detectors}
            regulator={state.regulator}
            autoOpen={autoOpen}
            sim={scoreboard?.simulated_macro_auc ?? null}
            real={valueOf(realL)?.scores}
            ledger={ledger}
            onRegulator={(name) => dispatch({ type: "setRegulator", name })}
            onAutoOpen={(on) => {
              setAutoOpen(on);
              writeAutoOpen(on);
            }}
            onShow={() => {
              if (!state.lens) dispatch({ type: "toggleLens" });
              closeResults();
            }}
            onClose={closeResults}
          />
        )}
        {seen.current.has("cartel") && (
          <Drawer title="Cartel members" hidden={openKind !== "cartel"} onClose={closeMenu}>
            <Tabs
              {...tab("cartel_group", "learning")}
              tabs={[
                {
                  id: "learning",
                  label: "Learning members",
                  node: (
                    <Tabs
                      {...tab("cartel_learning", "agent")}
                      tabs={[
                        {
                          id: "agent",
                          label: "The cartel learns",
                          node: policy ? (
                            <AgentScene
                              policy={policy}
                              onRun={(p) => {
                                loopTour.current = false;
                                dispatch({ type: "tour", index: null });
                                closeMenu();
                                setParams(p);
                                void startRun(p);
                              }}
                            />
                          ) : (
                            <Unavailable what="agent" load={policyL} onRetry={reloadPolicy} />
                          ),
                        },
                        {
                          id: "defect",
                          label: "Members who defect",
                          node: defection ? <Defection result={defection} /> : <Unavailable what="defection" load={defL} onRetry={reloadDef} />,
                        },
                        { id: "live", label: "Learn live", node: <LiveDefection /> },
                      ]}
                    />
                  ),
                },
                {
                  id: "non",
                  label: "Non-learning members",
                  node: (
                    <Tabs
                      {...tab("cartel_non", "setup")}
                      tabs={[
                        {
                          id: "setup",
                          label: "Set up a market",
                          node: meta ? (
                            <SetupSheet
                              meta={meta}
                              params={params}
                              busy={busy}
                              runs={state.runs}
                              currentId={state.currentId}
                              pinned={state.pinnedRuns}
                              onChange={setParams}
                              onRun={() => {
                                dispatch({ type: "tour", index: null });
                                void startRun(params);
                              }}
                              onPin={(id) => dispatch({ type: "pinRun", id })}
                            />
                          ) : (
                            <p className="notice">Waiting for the backend: see the message at the top and press Retry.</p>
                          ),
                        },
                        { id: "challenge", label: "Beat the agent", node: <Challenge /> },
                      ]}
                    />
                  ),
                },
              ]}
            />
          </Drawer>
        )}
        {seen.current.has("detectors") && (
          <Drawer title="All about the detectors studied" hidden={openKind !== "detectors"} onClose={closeMenu} wide>
            <Tabs
              {...tab("det_group", "all")}
              tabs={[
                { id: "all", label: "All detectors", node: <AllDetectors sim={scoreboard?.simulated_macro_auc ?? null} real={valueOf(realL)?.scores} /> },
                {
                  id: "learning",
                  label: "Learning detectors",
                  node: (
                    <Tabs
                      {...tab("det_learning", "table")}
                      tabs={[
                        { id: "table", label: "The detectors", node: <DetectorsPanel kind="learning" sim={scoreboard?.simulated_macro_auc ?? null} real={valueOf(realL)?.scores} /> },
                        { id: "regulate", label: "Be the regulator", node: <Regulate /> },
                      ]}
                    />
                  ),
                },
                {
                  id: "fixed",
                  label: "Non-learning detectors",
                  node: <DetectorsPanel kind="fixed" sim={scoreboard?.simulated_macro_auc ?? null} real={valueOf(realL)?.scores} />,
                },
              ]}
            />
          </Drawer>
        )}
        {seen.current.has("evidence") && (
          <Drawer title="Tour, real data, arms race" hidden={openKind !== "evidence"} onClose={closeMenu}>
            <Tabs
              {...tab("evidence", "tour")}
              tabs={[
                {
                  id: "tour",
                  label: "Tour",
                  node: tour ? (
                    <div>
                      <p>Five short stories, played one after another on the desk with a caption each. Each ends by stating the recorded outcome. Press Escape to end the tour.</p>
                      <button type="button" className="btn primary" onClick={() => runStory(0)}>Start the guided tour</button>
                    </div>
                  ) : (
                    <Unavailable what="tour" load={tourL} onRetry={reloadTour} />
                  ),
                },
                {
                  id: "real",
                  label: "Real tenders",
                  node: (
                    <div>
                      <RealTenders
                        load={realL}
                        onRetry={reloadReal}
                        busy={busy}
                        onPlay={(country, start) => {
                          loopTour.current = false;
                          dispatch({ type: "tour", index: null });
                          closeMenu();
                          void startRealRun(country, start);
                        }}
                      />
                      <AboutBody />
                    </div>
                  ),
                },
                { id: "race", label: "Arms race", node: race ? <ArmsRace result={race} /> : <Unavailable what="armsrace" load={raceL} onRetry={reloadRace} /> },
                { id: "racelive", label: "Race live", node: <LiveRace /> },
              ]}
            />
          </Drawer>
        )}
        {state.drawer?.kind === "detector" && meta && (
          <Drawer title={detectorTitle(state.drawer.name)} onClose={closeMenu}>
            <DetectorDetail name={state.drawer.name} run={run} scoreboard={scoreboard} credited={state.drawer.name.startsWith("pub:")} />
            {run && !isReal && !state.drawer.name.startsWith("pub:") && <Explain key={`${run.id}-${state.drawer.name}`} name={state.drawer.name} market={run.market} />}
            {run && isReal && !state.drawer.name.startsWith("pub:") && <p className="notice">&quot;Why this score?&quot; is not offered for real windows: it needs the whole window, and the desk shows only the busiest firms.</p>}
          </Drawer>
        )}
      </div>
    </>
  );
}
