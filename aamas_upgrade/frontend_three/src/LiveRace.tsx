import { useEffect, useRef, useState } from "react";

import { streamLiveRace } from "./api";
import { friendlyError } from "./logic";
import type { RaceEvent, RaceLearning, RaceRecorded, LiveRaceRound } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;
const W = 300;
const H = 160;
const X0 = 30;
const X1 = W - 40;
const Y0 = 8;
const Y1 = H - 24;

export const ROUNDS = [2, 3, 4];
export const TRIES = [48, 96, 144];

interface Series {
  key: string;
  label: string;
  color: string;
  dash?: string;
  values: number[];
}

/** Pure: the four lines drawn across rounds. */
export function raceSeries(rounds: LiveRaceRound[]): Series[] {
  return [
    { key: "before", label: "learned cartel vs the regulator it trained against", color: "var(--ours)", values: rounds.map((r) => r.before.learned_cartel_evasion) },
    { key: "after", label: "same cartel vs the retrained regulator", color: "var(--stamp)", dash: "5 3", values: rounds.map((r) => r.after.learned_cartel_evasion) },
    { key: "default", label: "default cartel vs the retrained regulator", color: "var(--graphite)", values: rounds.map((r) => r.after.default_cartel_evasion) },
    { key: "honest", label: "honest markets with no alarm (retrained regulator)", color: "var(--cv)", values: rounds.map((r) => r.after.honest_no_alarm) },
  ];
}

/** Pure: one plain sentence about a finished round, without drawing a conclusion the sample cannot carry. */
export function roundSentence(r: LiveRaceRound): string {
  const b = r.before.learned_cartel_evasion;
  const a = r.after.learned_cartel_evasion;
  const move = a < b ? "fell" : a > b ? "rose" : "did not change";
  return `Round ${r.round}: the cartel's best setting (winner inflation up to ${pct(r.best_arm.inflation)}, cover gap up to ${pct(r.best_arm.gap)}) evaded ${pct(b)} of the held-out markets; after the regulator retrained on this round's ${r.examples_added} markets it ${a === b ? "evaded the same share" : `evaded ${pct(a)}`}, so evasion ${move}. Honest markets with no alarm: ${pct(r.before.honest_no_alarm)} before, ${pct(r.after.honest_no_alarm)} after.`;
}

function Chart({ rounds, total }: { rounds: LiveRaceRound[]; total: number }) {
  const x = (i: number) => X0 + (total <= 1 ? 0.5 : i / (total - 1)) * (X1 - X0);
  const y = (v: number) => Y1 - v * (Y1 - Y0);
  const series = raceSeries(rounds);
  return (
    <>
      <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evasion and no-alarm rates by round, live race" style={{ height: "auto" }}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={X0} x2={X1} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeWidth={0.6} />
            <text x={X0 - 4} y={y(t) + 3} textAnchor="end" style={{ fontSize: 8, fill: "var(--ink-2)" }}>{pct(t)}</text>
          </g>
        ))}
        {Array.from({ length: total }, (_, i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle" style={{ fontSize: 8, fill: "var(--ink-2)" }}>{`round ${i + 1}`}</text>
        ))}
        {series.map((s) => (
          <g key={s.key}>
            <polyline data-testid={`race-${s.key}`} fill="none" stroke={s.color} strokeWidth={1.8} strokeDasharray={s.dash} points={s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ")} />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={2.8} fill="var(--paper-3)" stroke={s.color} strokeWidth={1.5} />
            ))}
          </g>
        ))}
      </svg>
      <div className="legend">
        {series.map((s) => (
          <span key={s.key}>
            <i className="dot" style={{ background: s.color }} />
            {`${s.key}: ${s.label}`}
          </span>
        ))}
      </div>
    </>
  );
}

function Recorded({ r }: { r: RaceRecorded }) {
  return (
    <p className="notice">
      {`The recorded race (${r.n_runs} runs on the original grid, 250 tries a round) averaged ${pct(r.evasion_vs_original)} cartel evasion against the original regulator and ${pct(r.evasion_after_last_update)} after its last retraining, with the default cartel at ${pct(r.default_after_last)} and ${pct(r.honest_quiet_last)} of honest markets with no alarm. A live race has fewer tries and held-out markets, so its rates are noisier and are not directly comparable.`}
    </p>
  );
}

/** "Race live": a small arms race run on the server while the visitor watches. */
export default function LiveRace() {
  const [rounds, setRounds] = useState(3);
  const [tries, setTries] = useState(96);
  const [seed, setSeed] = useState(0);
  const [running, setRunning] = useState(false);
  const [total, setTotal] = useState(0);
  const [recorded, setRecorded] = useState<RaceRecorded | null>(null);
  const [status, setStatus] = useState("");
  const [learning, setLearning] = useState<RaceLearning | null>(null);
  const [done, setDone] = useState<LiveRaceRound[]>([]);
  const [finished, setFinished] = useState(false);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setTotal(rounds);
    setRecorded(null);
    setStatus("Fitting the regulator (the first race takes longer)...");
    setLearning(null);
    setDone([]);
    setFinished(false);
    setError("");
    try {
      await streamLiveRace(
        { rounds, tries, heldout: 24, seed },
        (e: RaceEvent) => {
          if (e.type === "start") {
            setRecorded(e.recorded);
            setStatus("Starting...");
          } else if (e.type === "round_start") setStatus(`Round ${e.round}: the cartel is trying settings`);
          else if (e.type === "learning") {
            setLearning(e);
            setStatus(`Round ${e.round}: the cartel is trying settings`);
          } else if (e.type === "retraining") setStatus(`Round ${e.round}: the regulator is retraining on the cartel's markets`);
          else if (e.type === "round") setDone((d) => [...d, e]);
          else if (e.type === "done") {
            setStatus("");
            setFinished(true);
            setLearning(null);
          } else if (e.type === "error") setError(friendlyError(e.detail));
        },
        controller.signal,
      );
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(friendlyError((e as Error).message));
    } finally {
      if (abort.current === controller) setRunning(false);
    }
  };
  const stop = () => {
    abort.current?.abort();
    setRunning(false);
    setStatus("");
  };

  return (
    <div>
      <p>
        Run a small arms race yourself. Each round the cartel agent tries cover-bidding settings against the regulator as it stands and keeps what slips past our four detectors. Then the regulator is shown all of that round&apos;s cartel markets as collusion examples, retrains, and sets its alarm thresholds again for 5% false alarms. This runs on the server, live: about 20 seconds for the first round and about 12 seconds for each later one.
      </p>
      <p className="notice">
        To keep it short, the cartel tries 12 settings at a time, with fewer tries and held-out markets than the recorded race, and the regulator&apos;s Bandit-Selected Boosting detector keeps the signal groups it chose at the start and only refits its model. Every rate is the share of 24 fresh markets, so it carries about 20 points of uncertainty (95%).
      </p>
      <fieldset className="field inline" style={{ border: 0, padding: 0 }}>
        <legend>Rounds</legend>
        {ROUNDS.map((n) => (
          <label key={n}>
            <input type="radio" name="race-rounds" checked={rounds === n} disabled={running} onChange={() => setRounds(n)} /> {n}
          </label>
        ))}
      </fieldset>
      <fieldset className="field inline" style={{ border: 0, padding: 0 }}>
        <legend>Cartel tries per round</legend>
        {TRIES.map((n) => (
          <label key={n}>
            <input type="radio" name="race-tries" checked={tries === n} disabled={running} onChange={() => setTries(n)} /> {n}
          </label>
        ))}
        <button type="button" className="btn" disabled={running} onClick={() => setSeed(Math.floor(Math.random() * 10))}>
          New random race
        </button>
        <small style={{ marginLeft: 8 }}>{`race ${seed}`}</small>
      </fieldset>
      {running ? (
        <button type="button" className="btn" onClick={stop} style={{ width: "100%" }}>
          Stop
        </button>
      ) : (
        <button type="button" className="btn primary" onClick={() => void start()} style={{ width: "100%" }}>
          Race live
        </button>
      )}
      {error && <p className="error">{error}</p>}

      {(running || done.length > 0 || finished) && (
        <>
          <h3>{finished ? "Finished" : "Racing..."}</h3>
          {status && <p aria-live="polite">{status}</p>}
          {learning && (
            <p aria-live="polite">
              {`Round ${learning.round}: ${learning.tries_done} of ${learning.tries} tries, ${learning.settings_tried} of 25 settings tried, ${pct(learning.evasion_so_far)} of tries slipped past all four detectors; best setting so far: winner inflation up to ${pct(learning.best_arm.inflation)}, cover gap up to ${pct(learning.best_arm.gap)}.`}
            </p>
          )}
          <Chart rounds={done} total={total} />
          {done.length > 0 && (
            <>
              <h3>What each round showed</h3>
              <ul>
                {done.map((r) => (
                  <li key={r.round}>{roundSentence(r)}</li>
                ))}
              </ul>
            </>
          )}
          {finished && recorded && <Recorded r={recorded} />}
          {finished && (
            <p className="notice">
              One live race is a small sample on simulated markets; the recorded repeats are the evidence. Try another race number to see how much two races differ.
            </p>
          )}
        </>
      )}
    </div>
  );
}
