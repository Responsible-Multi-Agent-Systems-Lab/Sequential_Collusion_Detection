import { useMemo } from "react";

import { detectorTitle } from "./logic";
import { instrumentState, scoresAt } from "./store";
import type { DetScore, DetectorInfo, Run } from "./types";

/** How far the needle may swing: the larger of the biggest deviation seen so far and a floor. */
export function dialScale(run: Run, name: string): number {
  let dev = 0;
  let thr = 0;
  for (const sc of Object.values(run.scores)) {
    const s = sc[name];
    if (!s) continue;
    thr = s.threshold;
    dev = Math.max(dev, Math.abs(s.score - s.threshold));
  }
  return Math.max(dev, 0.25 * Math.abs(thr), 0.05);
}

/** Needle angle in degrees from straight up (the alarm line): below the line leans left. */
export function needleAngle(s: DetScore, scale: number): number {
  return Math.max(-1, Math.min(1, (s.score - s.threshold) / scale)) * 68;
}

/** Marker position on a 0 to 100 meter: the alarm line is at 50, full deviation reaches 4 or 96. */
export function meterPosition(s: DetScore, scale: number): number {
  return 50 + Math.max(-1, Math.min(1, (s.score - s.threshold) / scale)) * 46;
}

interface DialProps {
  info: DetectorInfo;
  run: Run;
  t: number; // tenders the instrument has taken in
  ghost: Run | null;
  small?: boolean;
  onOpen: (name: string) => void;
}

function Dial({ info, run, t, ghost, small, onOpen }: DialProps) {
  const state = instrumentState(run, t);
  const shown = state.kind === "scored" ? run.scores[state.at] : state.kind === "reading" ? scoresAt(run, t).scores : null;
  const score = shown?.[info.name];
  const scale = dialScale(run, info.name);
  const ghostScore = ghost && state.kind !== "warming" ? scoresAt(ghost, t).scores?.[info.name] : undefined;
  const angle = state.kind === "warming" ? -90 : score ? needleAngle(score, scale) : 0;
  const alarm = state.kind === "scored" && !!score?.alarm;
  const label = detectorTitle(info.name);
  const cls = ["dial", info.ours ? "ours" : "pub", small ? "small" : "", state.kind, alarm ? "alarm" : ""].join(" ");
  const aria = `${label}: ${state.kind === "warming" ? "warming up" : state.kind === "reading" ? "reading" : alarm ? "alarm" : "quiet"}. Open details`;
  if (small) {
    const ghostAt = ghostScore ? meterPosition(ghostScore, scale) : null;
    return (
      <button type="button" className={cls} onClick={() => onOpen(info.name)} aria-label={aria}>
        <div className="dname">{label}</div>
        <svg className="meter" viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true">
          <rect x={0} y={3} width={50} height={2} fill="var(--quiet)" opacity={0.55} />
          <rect x={50} y={3} width={50} height={2} fill="var(--stamp)" opacity={0.75} />
          <rect x={49.5} y={0} width={1} height={8} fill="var(--ink)" />
          {ghostAt !== null && <rect className="ghost" x={ghostAt - 0.5} y={1} width={1} height={6} fill="var(--ink)" />}
          {state.kind !== "warming" && score && <rect className="marker" x={meterPosition(score, scale) - 1.5} y={0} width={3} height={8} fill="var(--pub)" />}
        </svg>
        <div className="sline">
          <span className="readout">
            {state.kind === "warming" ? `warming up ${state.seen}/10` : state.kind === "reading" ? "reading..." : score ? score.score.toFixed(2) : ""}
          </span>
          {alarm && <span className="stamp">ALARM</span>}
        </div>
      </button>
    );
  }
  return (
    <button type="button" className={cls} onClick={() => onOpen(info.name)} aria-label={aria}>
      <div className="dname">{label}</div>
      <svg viewBox="0 0 100 60" aria-hidden="true">
        <path d="M 12 52 A 38 38 0 0 1 50 14" fill="none" stroke="var(--quiet)" strokeWidth={5} opacity={0.55} />
        <path d="M 50 14 A 38 38 0 0 1 88 52" fill="none" stroke="var(--stamp)" strokeWidth={5} opacity={0.75} />
        <line x1={50} y1={9} x2={50} y2={17} stroke="var(--ink)" strokeWidth={1.6} />
        {ghostScore && <line className="ghost" x1={50} y1={52} x2={50} y2={20} stroke="var(--ink)" strokeWidth={2} style={{ transform: `rotate(${needleAngle(ghostScore, scale)}deg)` }} />}
        <line className="needle" x1={50} y1={52} x2={50} y2={18} stroke={info.ours ? "var(--ours)" : "var(--pub)"} strokeWidth={2.4} strokeLinecap="round" style={{ transform: `rotate(${angle}deg)` }} />
        <circle cx={50} cy={52} r={3.2} fill="var(--ink)" />
      </svg>
      {state.kind === "warming" && <div className="reading-label">{`warming up ${state.seen}/10`}</div>}
      {state.kind === "reading" && <div className="reading-label">reading...</div>}
      {state.kind === "scored" && score && <div className="readout">{`${score.score.toFixed(3)} / ${score.threshold.toFixed(3)}`}</div>}
      {state.kind === "scored" && state.ms !== null && <div className="readout">{`scored in ${Math.round(state.ms)} ms`}</div>}
      {state.kind === "reading" && state.lastAt > 0 && <div className="readout">{`last: tender ${state.lastAt}`}</div>}
      {alarm && <span className="stamp" key={`${run.id}-${state.kind === "scored" ? state.at : 0}`}>ALARM</span>}
    </button>
  );
}

interface Props {
  run: Run;
  detectors: DetectorInfo[];
  t: number;
  ghost: Run | null;
  onOpen: (name: string) => void;
}

export default function Bench({ run, detectors, t, ghost, onOpen }: Props) {
  const ours = useMemo(() => detectors.filter((d) => d.ours), [detectors]);
  const pubs = useMemo(() => detectors.filter((d) => !d.ours), [detectors]);
  return (
    <aside className="bench" aria-label="Detector bench">
      <h2>
        Our detectors <span>needle = distance from the alarm line</span>
      </h2>
      <div className="dials">
        {ours.map((d) => (
          <Dial key={d.name} info={d} run={run} t={t} ghost={ghost} onOpen={onOpen} />
        ))}
      </div>
      <h2>
        Published methods <span>our re-implementations, credited</span>
      </h2>
      <div className="dials small">
        {pubs.map((d) => (
          <Dial key={d.name} info={d} run={run} t={t} ghost={ghost} small onOpen={onOpen} />
        ))}
      </div>
      {run.error && <p className="error">The scoring stream failed: {run.error}</p>}
    </aside>
  );
}
