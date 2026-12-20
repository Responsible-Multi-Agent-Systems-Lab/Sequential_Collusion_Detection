import { useState } from "react";

import { postExplain } from "./api";
import type { ExplainDetector, Market } from "./types";

const fmt = (x: number | null) => (x === null ? "no value" : Math.abs(x) >= 100 ? x.toFixed(0) : x.toPrecision(3));

/** "Why this score?": how far each group of features, and each single feature, moves one detector's score
 *  when replaced by its honest-market median. Fetched on request for the current market. */
export default function Explain({ name, market }: { name: string; market: Market }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ExplainDetector | null>(null);

  const ask = async () => {
    setBusy(true);
    setError("");
    try {
      const r = await postExplain(market);
      const d = r.detectors[name];
      if (!d) throw new Error("no explanation for this detector");
      setResult(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const top = result ? Math.max(...result.groups.map((g) => g.drop), 1e-9) : 1;
  return (
    <div>
      <h3>Why this score?</h3>
      {!result && (
        <button type="button" className="btn" disabled={busy} onClick={() => void ask()}>
          {busy ? "Working it out..." : "Why this score?"}
        </button>
      )}
      {error && <p className="error">{error}</p>}
      {result && (
        <>
          <p>
            {result.alarm
              ? `This detector alarmed (score ${result.score.toFixed(2)} against a threshold of ${result.threshold.toFixed(2)}).`
              : `This detector did not alarm (score ${result.score.toFixed(2)} against a threshold of ${result.threshold.toFixed(2)}); the breakdown still shows what pushed its score up.`}{" "}
            Each bar is how much the score falls when that group of signals is replaced by what an honest market usually shows.
          </p>
          <div aria-label="Score drop by signal group">
            {result.groups.map((g) => (
              <div key={g.group} className="bar-row">
                <span className="bar-label" title={g.label}>{g.group}</span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${Math.max(0, g.drop / top) * 100}%` }} />
                </span>
                <span className="bar-num">{g.drop.toFixed(2)}</span>
              </div>
            ))}
          </div>
          <h3>The single signals that moved it most</h3>
          <table className="runs">
            <thead>
              <tr>
                <th>signal</th>
                <th>this market</th>
                <th>honest median</th>
                <th>score drop</th>
              </tr>
            </thead>
            <tbody>
              {result.features.map((f) => (
                <tr key={f.name}>
                  <td>{f.name}</td>
                  <td>{fmt(f.value)}</td>
                  <td>{fmt(f.honest_median)}</td>
                  <td>{f.drop.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="notice">
            This describes the detector&apos;s score, not proof of collusion. Signals that move together can share credit or hide each other, so a small drop does not mean a signal is unimportant. The honest median comes from simulated honest markets.
          </p>
        </>
      )}
    </div>
  );
}
