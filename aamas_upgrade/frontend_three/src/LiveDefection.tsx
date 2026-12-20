import { useEffect, useRef, useState } from "react";

import { streamLiveDefection } from "./api";
import { Strip } from "./Defection";
import { friendlyError } from "./logic";
import type { LiveEvent, LiveProgress, LiveRecorded, LiveRequest, LiveResult } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;
const W = 300;
const H = 150;
const X0 = 30;
const X1 = W - 8;
const Y0 = 8;
const Y1 = H - 22;

export const SIZES: { value: 4 | 12; label: string }[] = [
  { value: 4, label: "4 of 12 firms" },
  { value: 12, label: "all 12 firms" },
];
export const ENFORCEMENT = [0, 3, 10];
export const EPISODES = [150, 300, 500];

/** Pure: the polyline points of one series over the progress events (x by episode, y from 0 to 1). */
export function seriesPoints(progress: LiveProgress[], key: "defection_rate" | "war_share", episodes: number): string {
  return progress.map((p) => `${(X0 + (p.episode / Math.max(episodes, 1)) * (X1 - X0)).toFixed(1)},${(Y1 - Math.min(Math.max(p[key], 0), 1) * (Y1 - Y0)).toFixed(1)}`).join(" ");
}

/** Pure: which action the members currently value more, as a plain phrase. */
export function preference(q: [number, number]): string {
  if (q[0] === q[1]) return "no preference yet";
  return q[1] > q[0] ? "defecting looks better" : "complying looks better";
}

function QBars({ label, q }: { label: string; q: [number, number] }) {
  const top = Math.max(q[0], q[1], 1e-9);
  return (
    <div className="qrow">
      <span className="qlabel">{label}</span>
      {[
        ["comply", q[0]],
        ["defect", q[1]],
      ].map(([name, v]) => (
        <span key={name as string} className="qbar" title={`${name}: ${(v as number).toFixed(3)}`}>
          <span className="qname">{name as string}</span>
          <span className="qtrack">
            <span className="qfill" style={{ width: `${Math.max(0, (v as number) / top) * 100}%`, background: name === "defect" ? "var(--stamp)" : "var(--quiet)" }} />
          </span>
        </span>
      ))}
      <span className="qsay">{preference(q)}</span>
    </div>
  );
}

function Compare({ result, recorded }: { result: LiveResult; recorded: LiveRecorded | null }) {
  const rng = (r: { mean: number; min: number; max: number }, f: (x: number) => string) => `${f(r.mean)} (${f(r.min)} to ${f(r.max)})`;
  const price = (x: number) => `${(100 * x).toFixed(1)}%`;
  return (
    <table className="runs">
      <thead>
        <tr>
          <th />
          <th>this run</th>
          <th>{recorded ? `recorded study, ${recorded.n_runs} runs` : "recorded study"}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>defection</td>
          <td>{pct(result.defection_rate)}</td>
          <td>{recorded ? rng(recorded.defection_rate, pct) : "not run for this setting"}</td>
        </tr>
        <tr>
          <td>price war</td>
          <td>{pct(result.war_share)}</td>
          <td>{recorded ? rng(recorded.war_share, pct) : "-"}</td>
        </tr>
        <tr>
          <td>price paid</td>
          <td>{price(result.price)}</td>
          <td>{recorded ? rng(recorded.price, price) : "-"}</td>
        </tr>
        <tr>
          <td>detectors alarm</td>
          <td>{result.alarm_rate === undefined ? "not scored" : pct(result.alarm_rate)}</td>
          <td>{recorded?.alarm_rate ? rng(recorded.alarm_rate, pct) : "-"}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** "Learn live": the cartel members learn on the server while the visitor watches, then are tested on fresh markets. */
export default function LiveDefection() {
  const [size, setSize] = useState<4 | 12>(4);
  const [punish, setPunish] = useState(3);
  const [episodes, setEpisodes] = useState(300);
  const [seed, setSeed] = useState(0);
  const [running, setRunning] = useState(false);
  const [phase, setPhase] = useState<"idle" | "training" | "evaluating" | "done">("idle");
  const [progress, setProgress] = useState<LiveProgress[]>([]);
  const [result, setResult] = useState<LiveResult | null>(null);
  const [error, setError] = useState("");
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setRunning(true);
    setPhase("training");
    setProgress([]);
    setResult(null);
    setError("");
    const req: LiveRequest = { punish, size, episodes, seed, alarm: true };
    try {
      await streamLiveDefection(
        req,
        (e: LiveEvent) => {
          if (e.type === "progress") setProgress((p) => [...p, e]);
          else if (e.type === "evaluating") setPhase("evaluating");
          else if (e.type === "result") setResult(e);
          else if (e.type === "done") setPhase("done");
          else if (e.type === "error") setError(friendlyError(e.detail));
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
    setPhase("idle");
  };

  const last = progress[progress.length - 1];
  return (
    <div>
      <p>
        Here the cartel members start knowing nothing. Over many fresh markets each learns, tender by tender, whether complying with the cover-bidding agreement or defecting pays more, and a defection starts a price war for the length you choose. This runs the real learning code on the server, live, and takes a few seconds to about half a minute.
      </p>
      <fieldset className="field inline" style={{ border: 0, padding: 0 }}>
        <legend>Cartel</legend>
        {SIZES.map((s) => (
          <label key={s.value} style={{ marginRight: 12 }}>
            <input type="radio" name="live-size" checked={size === s.value} disabled={running} onChange={() => setSize(s.value)} /> {s.label}
          </label>
        ))}
      </fieldset>
      <fieldset className="field inline" style={{ border: 0, padding: 0 }}>
        <legend>Price war after a defection</legend>
        {ENFORCEMENT.map((n) => (
          <label key={n} style={{ marginRight: 12 }}>
            <input type="radio" name="live-punish" checked={punish === n} disabled={running} onChange={() => setPunish(n)} /> {n === 0 ? "none" : `${n} tenders`}
          </label>
        ))}
      </fieldset>
      <fieldset className="field inline" style={{ border: 0, padding: 0 }}>
        <legend>Training markets</legend>
        {EPISODES.map((n) => (
          <label key={n} style={{ marginRight: 12 }}>
            <input type="radio" name="live-episodes" checked={episodes === n} disabled={running} onChange={() => setEpisodes(n)} /> {n}
          </label>
        ))}
        <button type="button" className="btn" disabled={running} onClick={() => setSeed(Math.floor(Math.random() * 1000))}>
          New random run
        </button>
        <small style={{ marginLeft: 8 }}>{`run ${seed}`}</small>
      </fieldset>
      {running ? (
        <button type="button" className="btn" onClick={stop} style={{ width: "100%" }}>
          Stop
        </button>
      ) : (
        <button type="button" className="btn primary" onClick={() => void start()} style={{ width: "100%" }}>
          Train live
        </button>
      )}
      {error && <p className="error">{error}</p>}

      {(running || progress.length > 0) && (
        <>
          <h3>{phase === "evaluating" ? "Testing on fresh markets..." : phase === "done" ? "Finished" : "Learning..."}</h3>
          <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Defection rate and price-war share while the members learn" style={{ height: "auto" }}>
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <line x1={X0} x2={X1} y1={Y1 - t * (Y1 - Y0)} y2={Y1 - t * (Y1 - Y0)} stroke="var(--rule)" strokeWidth={0.6} />
                <text x={X0 - 4} y={Y1 - t * (Y1 - Y0) + 3} textAnchor="end" style={{ fontSize: 8, fill: "var(--ink-2)" }}>{pct(t)}</text>
              </g>
            ))}
            <text x={(X0 + X1) / 2} y={H - 6} textAnchor="middle" style={{ fontSize: 8, fill: "var(--ink-2)" }}>training markets</text>
            <polyline data-testid="defection-line" fill="none" stroke="var(--stamp)" strokeWidth={1.8} points={seriesPoints(progress, "defection_rate", episodes)} />
            <polyline data-testid="war-line" fill="none" stroke="var(--graphite)" strokeWidth={1.4} strokeDasharray="4 3" points={seriesPoints(progress, "war_share", episodes)} />
          </svg>
          <div className="legend">
            <span><i className="dot" style={{ background: "var(--stamp)" }} />defecting</span>
            <span><i className="dot" style={{ background: "var(--graphite)" }} />in a price war</span>
          </div>
          {last && (
            <p aria-live="polite">
              {`Market ${last.episode} of ${episodes}: exploring ${pct(last.epsilon)} of the time, defecting ${pct(last.defection_rate)}, price war ${pct(last.war_share)}, price paid ${(100 * last.price).toFixed(1)}% of the estimate.`}
            </p>
          )}
          {last && (
            <>
              <h3>What the members think pays</h3>
              <QBars label="designated winner" q={last.q.winner} />
              <QBars label="cover member" q={last.q.cover} />
            </>
          )}
        </>
      )}

      {result && (
        <>
          <h3>{`Tested on ${result.n} fresh markets`}</h3>
          <Compare result={result} recorded={result.recorded} />
          {result.timelines.map((t, i) => (
            <div key={i} style={{ margin: "0.3rem 0" }}>
              <small>{`market ${i + 1}: `}</small>
              <Strip timeline={t} />
            </div>
          ))}
          <p className="notice">
            Green is a tender where everyone complied, red one with a defection, grey a price war. This is one learning run; runs differ a lot (the recorded study used three per setting), so read the range, not the single number. The members&apos; payoffs and the price-war rule are our assumptions.
          </p>
        </>
      )}
    </div>
  );
}
