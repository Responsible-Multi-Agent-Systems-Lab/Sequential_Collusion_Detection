import { useMemo } from "react";

import { ledgerRates, regulatorLabel, regulatorList, rocCurve, type LedgerEntry } from "./metrics";
import type { DetectorInfo, Run } from "./types";

const COUNTRIES = ["italy", "brazil", "japan"] as const;
const SERIES = [
  { id: "sim", label: "Simulated macro AUC (logged)" },
  ...COUNTRIES.map((c) => ({ id: c, label: `${c[0].toUpperCase()}${c.slice(1)}, real tenders (logged)` })),
];
const LABEL_W = 168;
const PLOT_W = 300; // AUC 0 to 1
const ROW_H = 22;
const TOP = 22;
const x = (auc: number) => LABEL_W + auc * PLOT_W;

interface Props {
  run: Run;
  detectors: DetectorInfo[];
  ledger: LedgerEntry[];
  sim: Record<string, number> | null;
  real: Record<string, number> | undefined;
}

function Cell({ hits, total, none }: { hits: number; total: number; none: string }) {
  return total === 0 ? <td className="none">{none}</td> : <td>{`${hits} of ${total} (${Math.round((hits / total) * 100)}%)`}</td>;
}

/** The runs of this session, and every AUC we have for each regulator side by side, labelled by what it is the AUC of. */
export default function AcrossTab({ run, detectors, ledger, sim, real }: Props) {
  const names = useMemo(() => regulatorList(detectors), [detectors]);
  const records = ledger.map((e) => e.record);
  const withCollusion = records.filter((r) => r.collusive).length;
  const runAuc = useMemo(() => Object.fromEntries(names.map((n) => [n, rocCurve(run, n).auc])), [run, names]);
  const logged = (name: string, series: string): number | undefined => (series === "sim" ? sim?.[name] : real?.[`${name}|${series}`]);

  return (
    <div className="across">
      <div>
        <p>
          {ledger.length === 0
            ? "No simulated run has finished yet this session."
            : `${ledger.length} simulated ${ledger.length === 1 ? "run" : "runs"} this session: ${withCollusion} with collusion, ${ledger.length - withCollusion} without.`}
        </p>
        <table className="restable">
          <thead>
            <tr>
              <th>Regulator</th>
              <th>Collusive runs alarmed</th>
              <th>Honest runs alarmed</th>
            </tr>
          </thead>
          <tbody>
            {names.map((n) => {
              const r = ledgerRates(records, n);
              return (
                <tr key={n}>
                  <th scope="row">{regulatorLabel(n)}</th>
                  <Cell hits={r.alarmedCollusive} total={r.collusiveRuns} none="no collusive runs" />
                  <Cell hits={r.alarmedHonest} total={r.honestRuns} none="no honest runs" />
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="notice">
          Each run is one case, judged by the alarm after its last tender. Real windows are not counted: their labels are the source&apos;s, and the alarm thresholds do not carry over to real tenders.
        </p>
      </div>
      <div>
        <ul className="serieskey" aria-label="Series">
          {SERIES.map((s) => (
            <li key={s.id}>
              <svg className="swatch" viewBox="0 0 12 8" aria-hidden="true">
                <rect className={`sw s-${s.id}`} width={12} height={8} />
              </svg>
              {s.label}
            </li>
          ))}
          <li>
            <svg className="swatch" viewBox="0 0 12 8" aria-hidden="true">
              <circle className="ringkey" cx={6} cy={4} r={3} />
            </svg>
            This run, tender level
          </li>
        </ul>
        <svg className="aucchart" viewBox={`0 0 ${LABEL_W + PLOT_W + 44} ${names.length * ROW_H + TOP + 14}`} role="img" aria-label="AUC of each regulator: logged on simulated markets, logged on real tenders, and in this run">
          <text x={x(0)} y={12} className="axis">0</text>
          <text x={x(1)} y={12} className="axis" textAnchor="end">1</text>
          <text x={x(0.5) + 3} y={12} className="axis">chance 0.5</text>
          {names.map((n, r) => {
            const y = TOP + r * ROW_H;
            const auc = runAuc[n];
            return (
              <g key={n}>
                <text x={LABEL_W - 6} y={y + 13} textAnchor="end">{regulatorLabel(n)}</text>
                {SERIES.map((s, k) => {
                  const v = logged(n, s.id);
                  return (
                    v !== undefined && (
                      <rect key={s.id} className={`bar s-${s.id}`} data-series={s.id} data-detector={n} x={LABEL_W} y={y + 1 + k * 5} width={v * PLOT_W} height={4}>
                        <title>{`${regulatorLabel(n)}, ${s.label}: ${v.toFixed(3)}`}</title>
                      </rect>
                    )
                  );
                })}
                {auc !== null && (
                  <circle className="runauc" data-detector={n} cx={x(auc)} cy={y + 10} r={4}>
                    <title>{`${regulatorLabel(n)}, this run: ${auc.toFixed(3)}`}</title>
                  </circle>
                )}
              </g>
            );
          })}
          <line className="chance" x1={x(0.5)} x2={x(0.5)} y1={16} y2={TOP + names.length * ROW_H} />
        </svg>
        <p className="notice">These are three different quantities: the logged macro AUC on simulated markets, the logged tender-level AUC on real tenders, and the AUC over the scored tenders of this one run. A bar and a ring are not on one scale of difficulty.</p>
      </div>
    </div>
  );
}
