import type { DefectionResult, DefectionRun } from "./types";

const pct = (x: number) => `${Math.round(100 * x)}%`;
const pct1 = (x: number) => `${(100 * x).toFixed(1)}%`;

export interface Spread {
  mean: number;
  min: number;
  max: number;
}
export interface Row {
  size: number;
  punish: number;
  n_runs: number;
  defection: Spread;
  war: Spread;
  price: Spread;
  payoff: Spread;
  alarm: Spread;
  timeline: string;
}

const spread = (v: number[]): Spread => ({ mean: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) });

/** Pure: one row per (cartel size, enforcement length), with the mean and range over the learning runs. */
export function defectionRows(result: DefectionResult): Row[] {
  const keys = [...new Set(result.runs.map((r) => `${r.size}|${r.punish}`))];
  return keys.map((k) => {
    const runs: DefectionRun[] = result.runs.filter((r) => `${r.size}|${r.punish}` === k);
    return {
      size: runs[0].size,
      punish: runs[0].punish,
      n_runs: runs.length,
      defection: spread(runs.map((r) => r.defection_rate)),
      war: spread(runs.map((r) => r.war_share)),
      price: spread(runs.map((r) => r.price)),
      payoff: spread(runs.map((r) => r.member_payoff)),
      alarm: spread(runs.map((r) => r.alarm_rate ?? 0)),
      timeline: runs[0].timelines[0] ?? "",
    };
  });
}

const range = (s: Spread, f: (x: number) => string) => `${f(s.mean)} (${f(s.min)} to ${f(s.max)})`;
const CELL: Record<string, string> = { C: "var(--quiet)", D: "var(--stamp)", P: "var(--graphite)", "-": "var(--paper-3)" };
const CELL_NAME: Record<string, string> = { C: "everyone complied", D: "a member defected", P: "price war", "-": "no cartel decision" };

export function Strip({ timeline }: { timeline: string }) {
  return (
    <span role="img" aria-label={`Tender by tender: ${timeline}`} style={{ display: "inline-flex", gap: 1 }}>
      {[...timeline].map((c, i) => (
        <i key={i} title={`tender ${i + 1}: ${CELL_NAME[c] ?? c}`} style={{ display: "inline-block", width: 5, height: 12, background: CELL[c] ?? "var(--paper-3)" }} />
      ))}
    </span>
  );
}

/** "Cartel members decide": learning members who can defect, recorded results. */
export default function Defection({ result }: { result: DefectionResult }) {
  const rows = defectionRows(result);
  const b = result.baselines;
  const sizes = [...new Set(rows.map((r) => r.size))];
  return (
    <div>
      <p>
        Here no cartel is imposed. Each member is its own learning agent and chooses, tender by tender, whether to follow the cover-bidding agreement or defect: bid honestly if it is the designated winner, or undercut the designated winner if it covers. A defector that wins keeps the whole margin. After any defection the members fight a price war (bid honestly) for a set number of tenders; 0 means no enforcement.
      </p>
      <p className="notice">
        {result.config.seeds} independent learning runs per row, each trained on {result.config.episodes} markets and then tested greedily on {result.config.eval} other fresh markets. Cells show the mean and the range over the runs. Simulated markets, 12 firms, 30 tenders; the payoffs and the enforcement rule are our assumptions (see the module notes).
      </p>
      {sizes.map((size) => {
        const honest = b[`honest_${size}`];
        const comply = b[`comply_${size}`];
        return (
          <div key={size}>
            <h3>{size === 12 ? "Every firm is in the cartel (12 of 12)" : `${size} of 12 firms in the cartel, the rest competing`}</h3>
            <table className="runs">
              <thead>
                <tr>
                  <th>enforcement</th>
                  <th>defection</th>
                  <th>price war</th>
                  <th>price paid</th>
                  <th>member payoff</th>
                  <th>detectors alarm</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>no cartel</td>
                  <td>n/a</td>
                  <td>n/a</td>
                  <td>{pct1(honest.price)}</td>
                  <td>{honest.member_payoff.toFixed(4)}</td>
                  <td>{pct(honest.alarm_rate ?? 0)}</td>
                </tr>
                <tr>
                  <td>imposed (nobody defects)</td>
                  <td>0%</td>
                  <td>0%</td>
                  <td>{pct1(comply.price)}</td>
                  <td>{comply.member_payoff.toFixed(4)}</td>
                  <td>{pct(comply.alarm_rate ?? 0)}</td>
                </tr>
                {rows
                  .filter((r) => r.size === size)
                  .map((r) => (
                    <tr key={r.punish}>
                      <td>{r.punish === 0 ? "learning, none" : `learning, ${r.punish}-tender war`}</td>
                      <td>{range(r.defection, pct)}</td>
                      <td>{range(r.war, pct)}</td>
                      <td>{range(r.price, pct1)}</td>
                      <td>{range(r.payoff, (x) => x.toFixed(4))}</td>
                      <td>{range(r.alarm, pct)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {rows
              .filter((r) => r.size === size)
              .map((r) => (
                <div key={r.punish} style={{ margin: "0.3rem 0" }}>
                  <small>{r.punish === 0 ? "no enforcement" : `${r.punish}-tender war`}: </small>
                  <Strip timeline={r.timeline} />
                </div>
              ))}
          </div>
        );
      })}
      <p className="notice">
        Price is the winning bid as a share of the public estimate and member payoff is the mean margin per tender per member, as a share of the estimate. In the strips, green is a tender where everyone complied, red a tender with a defection, grey a price war, and pale a tender with fewer than two members bidding. The first learning run&apos;s first test market is shown for each row.
      </p>
    </div>
  );
}
