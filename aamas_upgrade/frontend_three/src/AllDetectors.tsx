import { useState } from "react";

import { COUNTRIES, CV_KEY, FACTS, realSentence } from "./DetectorsPanel";

export type SortKey = "sim" | (typeof COUNTRIES)[number];

export interface DetectorRow {
  label: string;
  ours: boolean;
  who: string;
  learns: boolean;
  how: string;
  sim: number | undefined;
  real: Record<string, number | undefined>;
}

const CV_HOW = "Coefficient of variation of the bids in each tender";

/** The 13 detectors and the published CV screen, with the logged AUCs, best first on the chosen column (those without a value last, in their own order). */
export function detectorRows(sim: Record<string, number> | null, real: Record<string, number> | undefined, by: SortKey): DetectorRow[] {
  const rows: DetectorRow[] = FACTS.map((f) => ({
    label: f.label,
    ours: f.ours,
    who: f.ours ? "ours" : "credited",
    learns: f.learns,
    how: f.short,
    sim: sim?.[f.name],
    real: Object.fromEntries(COUNTRIES.map((c) => [c, real?.[`${f.name}|${c}`]])),
  }));
  rows.push({
    label: "CV screen",
    ours: false,
    who: "published, credited",
    learns: false,
    how: CV_HOW,
    sim: undefined,
    real: Object.fromEntries(COUNTRIES.map((c) => [c, real?.[`${CV_KEY}|${c}`]])),
  });
  const value = (r: DetectorRow) => (by === "sim" ? r.sim : r.real[by]);
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = value(a.r);
      const y = value(b.r);
      if (x === undefined || y === undefined) return x === y ? a.i - b.i : x === undefined ? 1 : -1;
      return y - x || a.i - b.i;
    })
    .map((e) => e.r);
}

const show = (x: number | undefined) => (x === undefined ? "-" : x.toFixed(3));
const title = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;

const LABEL_W = 168;
const BAR_W = 200;
const ROW_H = 24;
const AUC_FLOOR = 0.4; // the bars start here, not at 0, as in the project report
const x = (auc: number) => LABEL_W + ((auc - AUC_FLOOR) / (1 - AUC_FLOOR)) * BAR_W;

/** Horizontal bars of the simulated AUC, best first, with the chance line at 0.5. */
function SimChart({ rows }: { rows: DetectorRow[] }) {
  const bars = rows.filter((r) => r.sim !== undefined).sort((a, b) => (b.sim as number) - (a.sim as number));
  if (bars.length === 0) return <p className="notice">No logged simulated AUC is available.</p>;
  return (
    <svg className="aucchart" viewBox={`0 0 ${LABEL_W + BAR_W + 44} ${bars.length * ROW_H + 28}`} role="img" aria-label="Simulated AUC of each detector">
      <text x={LABEL_W} y={12} className="axis">{`AUC from ${AUC_FLOOR.toFixed(2)}`}</text>
      {bars.map((r, i) => (
        <g key={r.label}>
          <text x={LABEL_W - 6} y={28 + i * ROW_H + 12} textAnchor="end">{r.label}</text>
          <rect className="auc-bar" data-detector={r.label} x={LABEL_W} y={28 + i * ROW_H + 2} width={x(r.sim as number) - LABEL_W} height={ROW_H - 8} fill={r.ours ? "var(--ours)" : "var(--pub)"} />
          <text x={x(r.sim as number) + 4} y={28 + i * ROW_H + 12}>{show(r.sim)}</text>
        </g>
      ))}
      <line className="chance" x1={x(0.5)} x2={x(0.5)} y1={16} y2={bars.length * ROW_H + 28} />
      <text x={x(0.5) + 3} y={24} className="axis">chance 0.5</text>
    </svg>
  );
}

interface Props {
  sim: Record<string, number> | null;
  real: Record<string, number> | undefined;
}

/** Every detector studied, side by side: whose it is, whether it learns, how it works, and its AUC on simulated markets and on real tenders. */
export default function AllDetectors({ sim, real }: Props) {
  const [by, setBy] = useState<SortKey>("sim");
  const rows = detectorRows(sim, real, by);
  const sentences = real ? COUNTRIES.map((c) => realSentence(real, c)).filter(Boolean) : [];
  return (
    <div className="alldet">
      <div>
        <div className="sortrow" role="group" aria-label="Sort the table by">
          <span>Sort by</span>
          {(["sim", ...COUNTRIES] as SortKey[]).map((k) => (
            <button type="button" key={k} aria-pressed={by === k} onClick={() => setBy(k)}>
              {k === "sim" ? "Simulated" : title(k)}
            </button>
          ))}
        </div>
        <table className="dettable">
          <thead>
            <tr>
              <th>Detector</th>
              <th>Whose</th>
              <th>Learns</th>
              <th>How it works</th>
              <th>Simulated</th>
              {COUNTRIES.map((c) => (
                <th key={c}>{title(c)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className={r.ours ? "ours" : "pub"}>
                <th scope="row">{r.label}</th>
                <td>{r.who}</td>
                <td>{r.learns ? "learns" : "fixed"}</td>
                <td className="how">{r.how}</td>
                <td className="num">{show(r.sim)}</td>
                {COUNTRIES.map((c) => (
                  <td key={c} className="num">{show(r.real[c])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="notice">
          Simulated: macro leave-one-mechanism-out AUC on simulated validation markets. Italy, Brazil and Japan: tender-level AUC on real tenders. A dash means no logged value: the detector was not run there, or the real-tender files are not available.
        </p>
        {sentences.map((s) => (
          <p key={s} className="realline">{s}</p>
        ))}
      </div>
      <SimChart rows={rows} />
    </div>
  );
}
