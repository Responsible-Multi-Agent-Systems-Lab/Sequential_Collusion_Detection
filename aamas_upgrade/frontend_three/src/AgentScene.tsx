import { useState } from "react";

import { cartelRun, runningMean } from "./logic";
import type { AgentPolicy, SimParams } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;

interface Props {
  policy: AgentPolicy;
  onRun: (params: SimParams, label: string) => void;
}

/** The "cartel learns" drawer: what the agent is, what it learned (from the recorded policy), and two runs on the desk. */
export default function AgentScene({ policy, onRun }: Props) {
  const [seed, setSeed] = useState(21);
  const inflations = [...new Set(policy.arms.map((a) => a.inflation))].sort((a, b) => a - b);
  const gaps = [...new Set(policy.arms.map((a) => a.gap))].sort((a, b) => a - b);
  const best = policy.arms[policy.best];
  const h = policy.heldout;
  const curve = runningMean(policy.trajectory.map((t) => t.reward), 50);
  const top = Math.max(...curve, 1e-9);
  const pts = curve.map((v, i) => `${20 + (i / Math.max(curve.length - 1, 1)) * 460},${100 - (v / top) * 84}`).join(" ");
  const onEdge = best.inflation === Math.max(...inflations) || best.gap === Math.max(...gaps);

  return (
    <div>
      <p>
        A cartel agent controls a cover-bidding cartel of {policy.definition.cartel.size} firms among {policy.definition.cartel.firms}. It learns how much its designated winner can inflate its price, and how far apart its cover bids sit, without our detectors raising an alarm. It learns by trial: one fresh market per try, {policy.generated_with.rounds} tries, using a standard bandit rule (UCB1) over {policy.arms.length} settings.
      </p>
      <p className="notice">
        Reward (a proxy, not a profit): {policy.definition.reward}. The regulator is {policy.definition.regulator}; it does not adapt back, and &quot;evaded&quot; means {policy.definition.evaded}.
      </p>

      <h3>On {h.learned_cartel.n} fresh markets the agent never trained on</h3>
      <div className="bar">
        <span>default cartel</span>
        <span style={{ background: "var(--rule-soft)" }}>
          <div className="fill" style={{ width: pct(h.default_cartel.evasion_rate) }} />
        </span>
        <span>{pct(h.default_cartel.evasion_rate)}</span>
      </div>
      <div className="bar">
        <span>learned cartel</span>
        <span style={{ background: "var(--rule-soft)" }}>
          <div className="fill ours" style={{ width: pct(h.learned_cartel.evasion_rate) }} />
        </span>
        <span>{pct(h.learned_cartel.evasion_rate)}</span>
      </div>
      <p>
        Share of markets where none of our four detectors alarmed. Expected overcharge per market (inflation times that share): {(100 * h.default_cartel.mean_overcharge).toFixed(1)}% for the default cartel, {(100 * h.learned_cartel.mean_overcharge).toFixed(1)}% for the learned one.
      </p>

      <h3>What it tried: share of markets evaded, by setting</h3>
      <div role="table" aria-label="Evasion rate by winner inflation and cover gap" style={{ display: "grid", gridTemplateColumns: `70px repeat(${gaps.length}, 1fr)`, gap: 2, fontFamily: "var(--mono)", fontSize: 11 }}>
        <span />
        {gaps.map((g) => (
          <span key={g} style={{ textAlign: "center" }}>{`gap ${pct(g)}`}</span>
        ))}
        {inflations.map((inf) => (
          <div key={inf} style={{ display: "contents" }}>
            <span>{`infl ${pct(inf)}`}</span>
            {gaps.map((g) => {
              const a = policy.arms.find((x) => x.inflation === inf && x.gap === g)!;
              const rate = a.evasion_rate ?? 0;
              const isBest = a === best;
              return (
                <span
                  key={g}
                  role="cell"
                  className={isBest ? "armcell best" : "armcell"}
                  title={`inflation up to ${pct(inf)}, cover gap up to ${pct(g)}: ${a.pulls} tries, evaded ${pct(rate)}`}
                  style={{ background: `color-mix(in srgb, var(--stamp) ${Math.round(rate * 100)}%, var(--paper))`, outline: isBest ? "2px solid var(--ink)" : "none", textAlign: "center", padding: "4px 0" }}
                >
                  {pct(rate)}
                </span>
              );
            })}
          </div>
        ))}
      </div>
      <p className="notice">
        Rows: the largest inflation of the winner. Columns: the largest gap of the cover bids above it. Darker means more markets evaded. Outlined: the setting the agent chose. {onEdge ? "It sits on the edge of the grid, so a larger grid might do better." : ""}
      </p>

      <h3>The learning curve (average overcharge per try, last 50 tries)</h3>
      <svg className="trace" viewBox="0 0 500 120" role="img" aria-label="Average overcharge per try over the course of learning">
        <polyline fill="none" stroke="var(--ours)" strokeWidth={1.8} points={pts} />
        <text x={20} y={114} style={{ fontSize: 10, fill: "var(--ink-2)" }}>try 1</text>
        <text x={480} y={114} textAnchor="end" style={{ fontSize: 10, fill: "var(--ink-2)" }}>{`try ${policy.trajectory.length}`}</text>
      </svg>

      <h3>Watch them on the desk</h3>
      <div className="field">
        <label htmlFor="agent-seed">Market seed</label>
        <div className="row2">
          <input id="agent-seed" type="number" min={0} value={seed} onChange={(e) => setSeed(Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
          <button type="button" className="btn" onClick={() => setSeed(Math.floor(Math.random() * 100000))}>
            New random seed
          </button>
        </div>
      </div>
      <div className="row2">
        <button type="button" className="btn" onClick={() => onRun(cartelRun(policy, h.default_cartel.cover, seed), "default cartel")}>
          Run the default cartel
        </button>
        <button type="button" className="btn primary" onClick={() => onRun(cartelRun(policy, policy.best_params, seed), "learned cartel")}>
          Run the learned cartel
        </button>
      </div>
      <p className="notice">
        Limits: one cartel scheme, 12 firms, 30 tenders, a regulator that stays fixed, and a proxy reward. It shows that our detectors can be evaded by spreading cover bids widely in this simulator. It is not a claim about real cartels.
      </p>
    </div>
  );
}
