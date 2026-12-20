import { useMemo, useState, type KeyboardEvent, type MouseEvent } from "react";

import { ANY_OURS, confusion, regulatorLabel, regulatorList, rocCurve, scoredTenders, type Confusion, type RocPoint } from "./metrics";
import type { DetectorInfo, Run } from "./types";

const SIZE = 340;
const LEFT = 40;
const TOP = 10;
const PLOT = 280;
const X = (fpr: number) => LEFT + fpr * PLOT;
const Y = (tpr: number) => TOP + (1 - tpr) * PLOT;
const DASHES = ["", "6 3", "2 2", "8 3 2 3", "4 4", "1 3", "10 3"];

/** One look per regulator: the colour says whose it is, the dash tells the ones of a kind apart. */
function lookOf(name: string, detectors: DetectorInfo[]): { stroke: string; dash: string } {
  if (name === ANY_OURS) return { stroke: "var(--ink)", dash: "" };
  const ours = detectors.find((d) => d.name === name)?.ours ?? false;
  const kind = detectors.filter((d) => d.ours === ours).map((d) => d.name);
  return { stroke: ours ? "var(--ours)" : "var(--pub)", dash: DASHES[kind.indexOf(name) % DASHES.length] };
}

function readout(name: string, p: RocPoint, c: Confusion): string {
  const collusive = c.tp + c.fn;
  const honest = c.fp + c.tn;
  const where = p.threshold === Infinity ? "above every score, so nothing alarms" : `${name === ANY_OURS ? "margin over the alarm line" : "score"} at least ${p.threshold.toFixed(3)}`;
  return `${regulatorLabel(name)}: ${where}. TPR ${p.tpr.toFixed(2)} (${Math.round(p.tpr * collusive)} of ${collusive}), FPR ${p.fpr.toFixed(2)} (${Math.round(p.fpr * honest)} of ${honest}).`;
}

interface Props {
  run: Run;
  detectors: DetectorInfo[];
  regulator: string; // the one the lens judges: the arrow keys start on its curve
}

/** ROC curves of this one run, a curve per regulator you tick, with the AUC of each in the legend. */
export default function RocTab({ run, detectors, regulator }: Props) {
  const names = useMemo(() => regulatorList(detectors), [detectors]);
  const curves = useMemo(() => Object.fromEntries(names.map((n) => [n, { ...rocCurve(run, n), counts: confusion(run, n) }])), [run, names]);
  const [shown, setShown] = useState<Set<string>>(() => new Set([...names.filter((n) => detectors.find((d) => d.name === n)?.ours), regulator]));
  const [pick, setPick] = useState<{ name: string; i: number } | null>(null);

  const scored = scoredTenders(run);
  const collusive = scored.filter((t) => run.market.truth.active[t - 1]).length;
  const honest = scored.length - collusive;
  const noCurve = scored.length === 0 ? "No tender was scored, so there is no ROC curve." : collusive === 0 ? "This run has no collusive scored tenders, so there is no ROC curve." : honest === 0 ? "This run has no honest scored tenders, so there is no ROC curve." : null;

  const toggle = (name: string) => {
    const next = new Set(shown);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setShown(next);
    if (pick?.name === name) setPick(null);
  };
  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return;
    const fpr = (((e.clientX - box.left) / box.width) * SIZE - LEFT) / PLOT;
    const tpr = 1 - (((e.clientY - box.top) / box.height) * SIZE - TOP) / PLOT;
    let best: { name: string; i: number } | null = null;
    let nearest = Infinity;
    for (const name of shown)
      curves[name].points.forEach((p, i) => {
        const d = (p.fpr - fpr) ** 2 + (p.tpr - tpr) ** 2;
        if (d < nearest) {
          nearest = d;
          best = { name, i };
        }
      });
    if (best) setPick(best);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const name = pick?.name ?? (shown.has(regulator) ? regulator : [...shown][0]);
    const last = (curves[name]?.points.length ?? 0) - 1;
    if (last < 0) return;
    const i = pick?.i;
    const next = { ArrowRight: i === undefined ? 0 : Math.min(last, i + 1), ArrowLeft: i === undefined ? 0 : Math.max(0, i - 1), Home: 0, End: last }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    setPick({ name, i: next });
  };

  const picked = pick ? curves[pick.name].points[pick.i] : null;

  return (
    <div className="rocwrap">
      <div>
        {noCurve ? (
          <p className="notice">{noCurve}</p>
        ) : (
          <div role="group" tabIndex={0} aria-label="ROC chart. Arrow keys move along a curve." onKeyDown={onKey}>
            <svg className="roc" viewBox={`0 0 ${SIZE} ${SIZE}`} onMouseMove={onMove}>
              <rect x={LEFT} y={TOP} width={PLOT} height={PLOT} className="frame" />
              {[0, 0.5, 1].map((t) => (
                <g key={t}>
                  <text x={X(t)} y={TOP + PLOT + 12} textAnchor="middle">{t}</text>
                  <text x={LEFT - 6} y={Y(t) + 3} textAnchor="end">{t}</text>
                </g>
              ))}
              <text x={X(0.5)} y={SIZE - 6} textAnchor="middle" className="axis">FPR: honest tenders alarmed</text>
              <text x={10} y={Y(0.5)} textAnchor="middle" className="axis" transform={`rotate(-90 10 ${Y(0.5)})`}>TPR: collusive tenders alarmed</text>
              <line className="chance" x1={X(0)} y1={Y(0)} x2={X(1)} y2={Y(1)} />
              {names.filter((n) => shown.has(n)).map((n) => {
                const look = lookOf(n, detectors);
                const op = curves[n].operating;
                return (
                  <g key={n}>
                    <polyline className="roc" data-detector={n} points={curves[n].points.map((p) => `${X(p.fpr)},${Y(p.tpr)}`).join(" ")} fill="none" stroke={look.stroke} strokeDasharray={look.dash} />
                    {op && <circle className="op" data-detector={n} cx={X(op.fpr)} cy={Y(op.tpr)} r={4} fill={look.stroke} />}
                  </g>
                );
              })}
              {pick && picked && <circle className="pick" cx={X(picked.fpr)} cy={Y(picked.tpr)} r={7} />}
            </svg>
          </div>
        )}
        <p className="rocread" aria-live="polite">
          {pick && picked ? readout(pick.name, picked, curves[pick.name].counts) : "Move the pointer over a curve, or focus the chart and use the arrow keys, to read a point."}
        </p>
        <p className="notice">{`Each point is one scored tender inside one run, and a run has few of them, so these curves are rough: ${collusive} collusive and ${honest} honest scored tenders.`}</p>
        <p className="keynote">The filled dot on a curve is the regulator at its own alarm line.</p>
        <p className="keynote">An AUC below 0.5 can happen here: the score after t tenders counts everything up to t, so a cartel that goes quiet leaves high scores on the honest tenders that follow.</p>
      </div>
      <ul className="roclegend" aria-label="Regulators on the chart">
        {names.map((n) => {
          const look = lookOf(n, detectors);
          const auc = curves[n].auc;
          return (
            <li key={n} data-detector={n}>
              <label>
                <input type="checkbox" checked={shown.has(n)} onChange={() => toggle(n)} />
                <svg className="swatch" viewBox="0 0 24 6" aria-hidden="true">
                  <line x1={0} y1={3} x2={24} y2={3} stroke={look.stroke} strokeDasharray={look.dash} strokeWidth={2} />
                </svg>
                <span>{regulatorLabel(n)}</span>
                <span className="auc">{auc === null ? (collusive === 0 || honest === 0 ? "AUC n/a: one class" : "AUC n/a: no scores") : `AUC ${auc.toFixed(3)}`}</span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
