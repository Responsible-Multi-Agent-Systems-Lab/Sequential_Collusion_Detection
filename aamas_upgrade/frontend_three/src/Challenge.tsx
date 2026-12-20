import { useState } from "react";

import { postChallenge } from "./api";
import { detectorTitle } from "./logic";
import type { ChallengeResult } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;

/** "Beat the agent": the visitor sets the cartel's two knobs and is scored on six fixed fresh markets. */
export default function Challenge() {
  const [inflation, setInflation] = useState(0.1);
  const [gap, setGap] = useState(0.05);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ChallengeResult | null>(null);

  const play = async () => {
    setBusy(true);
    setError("");
    try {
      setResult(await postChallenge(inflation, gap));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const ref = result?.reference;
  return (
    <div>
      <p>
        You are the cartel. Choose how much your designated winner may inflate its price and how far your cover bids may sit above it, then play six fresh markets against our four detectors. You score the overcharge, but only in markets where none of the four detectors alarms at the end. Alarm in a market and that market scores zero.
      </p>
      <div className="field">
        <label htmlFor="ch-infl">{`Winner inflation, up to ${pct(inflation)}`}</label>
        <input id="ch-infl" type="range" min={0} max={0.5} step={0.01} value={inflation} onChange={(e) => setInflation(Number(e.target.value))} />
      </div>
      <div className="field">
        <label htmlFor="ch-gap">{`Cover gap, up to ${pct(gap)}`}</label>
        <input id="ch-gap" type="range" min={0} max={0.5} step={0.01} value={gap} onChange={(e) => setGap(Number(e.target.value))} />
      </div>
      <button type="button" className="btn primary" disabled={busy} onClick={() => void play()} style={{ width: "100%" }}>
        {busy ? "Playing six markets..." : "Play my cartel"}
      </button>
      {error && <p className="error">{error}</p>}

      {result && (
        <>
          <h3>Your six markets</h3>
          <div className="row2" style={{ flexWrap: "wrap" }} aria-label="Result per market">
            {result.results.map((m) => (
              <span key={m.seed} className={m.evaded ? "chip quiet" : "chip alarm"} title={m.evaded ? "no detector alarmed" : `alarmed: ${m.alarmed.map(detectorTitle).join(", ")}`}>
                {m.evaded ? "evaded" : `caught by ${m.alarmed.length}`}
              </span>
            ))}
          </div>
          <p>
            Evaded {result.evaded} of {result.markets} ({pct(result.evasion_rate)}). Overcharge if undetected: {(100 * result.overcharge_if_undetected).toFixed(1)}%. Your score (overcharge times the share evaded): <strong>{(100 * result.score).toFixed(1)}%</strong>.
          </p>
          {ref && (
            <>
              <h3>Against the agents</h3>
              <table className="runs">
                <thead>
                  <tr>
                    <th>cartel</th>
                    <th>evaded</th>
                    <th>score</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>you (6 markets)</td>
                    <td>{pct(result.evasion_rate)}</td>
                    <td>{(100 * result.score).toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td>default cartel ({ref.n} markets)</td>
                    <td>{pct(ref.default_cartel.evasion_rate)}</td>
                    <td>{(100 * ref.default_cartel.score).toFixed(1)}%</td>
                  </tr>
                  <tr>
                    <td>learned agent ({ref.n} markets)</td>
                    <td>{pct(ref.learned_cartel.evasion_rate)}</td>
                    <td>{(100 * ref.learned_cartel.score).toFixed(1)}%</td>
                  </tr>
                </tbody>
              </table>
              <p className="notice">
                Six markets are a small sample: your score can differ from your setting&apos;s true average by a lot. The agents were measured on {ref.n} different fresh markets. {result.score > ref.learned_cartel.score ? "You scored above the learned agent's average on this sample." : "You scored at or below the learned agent's average on this sample."}
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
