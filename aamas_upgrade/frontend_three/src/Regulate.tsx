import { useEffect, useState } from "react";

import { postRegulate } from "./api";
import type { RegulateResult } from "./types";

export const FAR_LEVELS = [0.01, 0.02, 0.05, 0.1, 0.2];
const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(100 * x)}%`);
const KIND_LABEL: Record<string, string> = {
  honest: "honest markets",
  default_cartel: "default cartel",
  learned_cartel: "learned cartel",
};
const W = 300;
const H = 190;
const X0 = 38;
const Y0 = 12;
const X1 = W - 12;
const Y1 = H - 32;

/** "Be the regulator": choose each detector's false-alarm level and how many must agree, on fixed markets. */
export default function Regulate() {
  const [farIdx, setFarIdx] = useState(2);
  const [k, setK] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<RegulateResult | null>(null);
  const [shown, setShown] = useState<{ far: number; k: number } | null>(null); // the setting the table on the screen was made with
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    if (!busy) {
      setSecs(0);
      return;
    }
    const id = window.setInterval(() => setSecs((n) => n + 1), 1000);
    return () => window.clearInterval(id);
  }, [busy]);

  const play = async () => {
    const far = FAR_LEVELS[farIdx];
    const agree = k;
    setBusy(true);
    setError("");
    try {
      setResult(await postRegulate(far, agree));
      setShown({ far, k: agree });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Once a table is on the screen it follows the sliders: the answer for a new setting comes back at once after the first run.
  // A failed run is shown once; moving a slider again clears it and tries again.
  const stale = shown !== null && (shown.far !== FAR_LEVELS[farIdx] || shown.k !== k);
  useEffect(() => {
    if (stale && !busy && !error) void play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, busy, error]);

  const x = (v: number) => X0 + Math.min(v, 1) * (X1 - X0);
  const y = (v: number) => Y1 - v * (Y1 - Y0);
  return (
    <div className="regulate">
      <p>
        You are the regulator. Each of our four detectors raises an alarm when its score passes a threshold. Choose how many honest markets each detector may falsely alarm on, and how many of the four must agree before you act. Then act on 60 fixed markets: 20 honest, 20 from a default cartel and 20 from the cartel the agent learned. Acting on an honest market is a wasted investigation.
      </p>
      <div className="field">
        <label htmlFor="rg-far">{`Each detector may alarm on ${pct(FAR_LEVELS[farIdx])} of honest markets`}</label>
        <input
          id="rg-far"
          type="range"
          min={0}
          max={FAR_LEVELS.length - 1}
          step={1}
          value={farIdx}
          onChange={(e) => {
            setError("");
            setFarIdx(Number(e.target.value));
          }}
        />
        <div className="stops" aria-hidden="true">
          {FAR_LEVELS.map((l) => (
            <span key={l}>{pct(l)}</span>
          ))}
        </div>
      </div>
      <div className="field">
        <label htmlFor="rg-k">{`Act when at least ${k} of 4 detectors alarm`}</label>
        <input
          id="rg-k"
          type="range"
          min={1}
          max={4}
          step={1}
          value={k}
          onChange={(e) => {
            setError("");
            setK(Number(e.target.value));
          }}
        />
        <div className="stops" aria-hidden="true">
          {[1, 2, 3, 4].map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
      </div>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void play()} style={{ width: "100%" }}>
        {busy ? `Acting on 60 markets... ${secs} s` : "Run my regulator"}
      </button>
      {busy && <p className="notice">The first run simulates and scores 60 markets, which takes 30 seconds to a minute. Later runs reuse them and answer at once. You can close this panel and come back: the answer is kept.</p>}
      {error && <p className="error">{error}</p>}

      {result && shown && (
        <div className={stale ? "stale" : undefined} aria-busy={stale}>
          <h3>What your regulator did</h3>
          <p className="runline">
            {stale
              ? busy
                ? `Updating for each detector at ${pct(FAR_LEVELS[farIdx])}, act when at least ${k} of 4 alarm...`
                : `Not updated. Showing: each detector at ${pct(shown.far)}, act when at least ${shown.k} of 4 alarm.`
              : `Showing: each detector at ${pct(shown.far)}, act when at least ${shown.k} of 4 alarm.`}
          </p>
          <table className="runs">
            <thead>
              <tr>
                <th>markets</th>
                <th>acted on</th>
                <th>share</th>
                <th>project setting</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(result.by_kind).map(([kind, v]) => (
                <tr key={kind}>
                  <td>{KIND_LABEL[kind] ?? kind}</td>
                  <td>{`${v.acted} of ${v.n}`}</td>
                  <td>{pct(v.rate)}</td>
                  <td>{pct(result.preset.by_kind[kind].rate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            Net score: <strong>{result.net}</strong> (cartel markets acted on minus honest markets acted on, counted equally). The project setting (each detector at 5%, act when any one alarms) scores {result.preset.net} on the same markets.
          </p>

          <h3>Every choice you could have made</h3>
          <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Learned-cartel catch rate against honest false-alarm rate for every setting" style={{ height: "auto" }}>
            <line x1={X0} x2={X1} y1={Y1} y2={Y1} stroke="var(--rule)" />
            <line x1={X0} x2={X0} y1={Y0} y2={Y1} stroke="var(--rule)" />
            <text x={(X0 + X1) / 2} y={H - 8} textAnchor="middle" style={{ fontSize: 9, fill: "var(--ink-2)" }}>honest markets acted on</text>
            <text x={6} y={(Y0 + Y1) / 2} style={{ fontSize: 9, fill: "var(--ink-2)" }} transform={`rotate(-90 6 ${(Y0 + Y1) / 2})`} textAnchor="middle">learned cartel caught</text>
            {[0, 0.5, 1].map((t) => (
              <g key={t}>
                <text x={X0 - 4} y={y(t) + 3} textAnchor="end" style={{ fontSize: 8, fill: "var(--ink-2)" }}>{pct(t)}</text>
                <text x={x(t)} y={Y1 + 11} textAnchor="middle" style={{ fontSize: 8, fill: "var(--ink-2)" }}>{pct(t)}</text>
              </g>
            ))}
            {result.curve.map((c) => (
              <circle key={`${c.far}-${c.k}`} cx={x(c.honest ?? 0)} cy={y(c.learned_cartel ?? 0)} r={2.6} fill="var(--paper-3)" stroke="var(--graphite)" />
            ))}
            <circle data-testid="mine" cx={x(result.by_kind.honest.rate ?? 0)} cy={y(result.by_kind.learned_cartel.rate ?? 0)} r={5} fill="var(--stamp)" stroke="var(--ink)" />
          </svg>
          <p className="notice">
            Each dot is one of the {result.curve.length} settings you could pick; the red dot is yours. There is no setting in the corner (all cartels caught, no honest market wrongly acted on). Moving toward more cartels caught costs more false alarms. With 20 markets per kind each share moves in steps of 5 points, and the false-alarm levels were set on separate honest markets, so the honest share here can differ from the level you chose.
          </p>
        </div>
      )}
    </div>
  );
}
