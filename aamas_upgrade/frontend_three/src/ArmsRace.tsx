import { armsRaceReading, wilson } from "./logic";
import type { ArmsRaceResult } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;
const W = 520;
const H = 230;
const X0 = 44;
const X1 = W - 130;
const Y0 = 18;
const Y1 = H - 34;

interface Series {
  key: string;
  label: string;
  color: string;
  dash?: string;
  values: number[];
}

/** The arms-race drawer: a learning cartel against a regulator that retrains, round by round (recorded results). */
export default function ArmsRace({ result }: { result: ArmsRaceResult }) {
  const rounds = result.rounds;
  const n = result.config.n_heldout;
  const x = (i: number) => X0 + (rounds.length === 1 ? 0.5 : i / (rounds.length - 1)) * (X1 - X0);
  const y = (v: number) => Y1 - v * (Y1 - Y0);
  const series: Series[] = [
    { key: "before", label: "learned cartel vs the regulator it trained against", color: "var(--ours)", values: rounds.map((r) => r.vs_regulator_before_update.learned_cartel_evasion) },
    { key: "after", label: "same cartel vs the retrained regulator", color: "var(--stamp)", dash: "5 3", values: rounds.map((r) => r.vs_regulator_after_update.learned_cartel_evasion) },
    { key: "default", label: "default cartel vs the retrained regulator", color: "var(--graphite)", values: rounds.map((r) => r.vs_regulator_after_update.default_cartel_evasion) },
    { key: "honest", label: "honest markets with no alarm (retrained regulator)", color: "var(--cv)", values: rounds.map((r) => r.vs_regulator_after_update.honest_no_alarm) },
  ];
  const reading = armsRaceReading(result);

  return (
    <div>
      <p>
        Each round the cartel agent learns against the regulator as it stands. Then the regulator is shown every market the cartel played that round as collusion examples, refits our four detectors and sets their alarm thresholds again for 5% false alarms on the same honest markets. Then the next round starts. {result.config.rounds} rounds, {result.config.pulls} tries per round.
      </p>
      <p className="notice">
        Every rate below is the share of {n} fresh markets that were never used for training, so each carries about {Math.round(100 * (wilson(0.5, n)[1] - wilson(0.5, n)[0]) / 2)} points of uncertainty. &quot;Evasion&quot; means none of our four detectors alarms at the end of the market. Simulated data only.
      </p>

      <h3>Round by round</h3>
      <svg className="trace" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Evasion and no-alarm rates by round" style={{ height: "auto" }}>
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={X0} x2={X1} y1={y(t)} y2={y(t)} stroke="var(--rule)" strokeWidth={0.6} />
            <text x={X0 - 6} y={y(t) + 3} textAnchor="end" style={{ fontSize: 9, fill: "var(--ink-2)" }}>{pct(t)}</text>
          </g>
        ))}
        {rounds.map((r, i) => (
          <text key={r.round} x={x(i)} y={H - 16} textAnchor="middle" style={{ fontSize: 10, fill: "var(--ink-2)" }}>{`round ${r.round}`}</text>
        ))}
        {series.map((s) => (
          <g key={s.key}>
            {s.values.map((v, i) => {
              const [lo, hi] = wilson(v, n);
              return <line key={i} x1={x(i)} x2={x(i)} y1={y(lo)} y2={y(hi)} stroke={s.color} strokeWidth={1} opacity={0.45} />;
            })}
            <polyline fill="none" stroke={s.color} strokeWidth={1.8} strokeDasharray={s.dash} points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} />
            {s.values.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={3} fill="var(--paper-3)" stroke={s.color} strokeWidth={1.6} />
            ))}
            <text x={X1 + 8} y={y(s.values[s.values.length - 1]) + 3} style={{ fontSize: 9, fill: s.color }}>{`${s.key} ${pct(s.values[s.values.length - 1])}`}</text>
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

      <h3>The numbers</h3>
      <table className="runs">
        <thead>
          <tr>
            <th>round</th>
            <th>cartel setting</th>
            <th>vs current</th>
            <th>after update</th>
            <th>default after</th>
            <th>honest quiet</th>
            <th>examples seen</th>
          </tr>
        </thead>
        <tbody>
          {rounds.map((r) => (
            <tr key={r.round}>
              <td>{r.round}</td>
              <td>{`infl ${pct(r.best_arm.inflation)} gap ${pct(r.best_arm.gap)}`}</td>
              <td>{pct(r.vs_regulator_before_update.learned_cartel_evasion)}</td>
              <td>{pct(r.vs_regulator_after_update.learned_cartel_evasion)}</td>
              <td>{pct(r.vs_regulator_after_update.default_cartel_evasion)}</td>
              <td>{pct(r.vs_regulator_after_update.honest_no_alarm)}</td>
              <td>{r.vs_regulator_after_update.regulator.n_collusive}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>What the numbers say</h3>
      <ul>
        {reading.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
      <p className="notice">
        Limits: the cartel and the regulator are both simple (a bandit over 25 settings; four detectors refitted on more examples), one scheme and one cartel size, a proxy reward, 12 firms and 30 tenders, simulated data only. &quot;Honest quiet&quot; is the share of honest markets where none of the four detectors alarms; with four detectors at 5% each, some honest markets alarm.
      </p>
    </div>
  );
}
