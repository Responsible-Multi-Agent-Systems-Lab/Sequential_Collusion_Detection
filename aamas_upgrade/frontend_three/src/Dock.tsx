import { useState, type KeyboardEvent, type MouseEvent, type RefObject } from "react";

import { firstAlarm, tapeLines } from "./logic";
import { ANY_OURS, regulatorLabel, verdictSays, type TenderVerdict } from "./metrics";
import { MIN_SCORED_TENDERS } from "./choreography";
import { SPEEDS } from "./store";
import type { DetectorInfo, Run } from "./types";

const icon = {
  play: <path d="M3 2 L13 8 L3 14 Z" />,
  pause: <path d="M3 2 H6 V14 H3 Z M10 2 H13 V14 H10 Z" />,
  back: <path d="M12 2 V14 L4 8 Z M3 2 H5 V14 H3 Z" />,
  fwd: <path d="M4 2 V14 L12 8 Z M11 2 H13 V14 H11 Z" />,
  start: <path d="M3 2 H5 V14 H3 Z M13 2 V14 L6 8 Z" />,
};
const Icon = ({ d }: { d: keyof typeof icon }) => (
  <svg viewBox="0 0 16 16" aria-hidden="true">
    {icon[d]}
  </svg>
);

interface TransportProps {
  run: Run | null;
  playhead: number;
  playing: boolean;
  speed: number;
  lens: boolean;
  verdicts: TenderVerdict[] | null; // the lens's verdict on each tender, null when the lens is off
  detectors: DetectorInfo[];
  regulator: string;
  onRegulator: (name: string) => void;
  regulatorRef: RefObject<HTMLSelectElement>; // so focus can return here when the results close
  resultsReady: boolean;
  onResults: () => void;
  onPlay: () => void;
  onPause: () => void;
  onStep: (delta: number) => void;
  onScrub: (n: number) => void;
  onSpeed: (s: number) => void;
  onLens: () => void;
}

export function Transport({ run, playhead, playing, speed, lens, verdicts, detectors, regulator, onRegulator, regulatorRef, resultsReady, onResults, onPlay, onPause, onStep, onScrub, onSpeed, onLens }: TransportProps) {
  const n = run?.market.n_tenders ?? 0;
  const fa = run ? firstAlarm(run) : null;
  const pos = (t: number) => `${(t / Math.max(n, 1)) * 100}%`;
  return (
    <div className="transport" role="group" aria-label="Playback">
      <button type="button" onClick={() => onScrub(0)} disabled={!run} aria-label="Back to the start">
        <Icon d="start" />
      </button>
      <button type="button" onClick={() => onStep(-1)} disabled={!run || playhead === 0} aria-label="Step back one tender">
        <Icon d="back" />
      </button>
      {playing ? (
        <button type="button" onClick={onPause} aria-label="Pause">
          <Icon d="pause" /> Pause
        </button>
      ) : (
        <button type="button" onClick={onPlay} disabled={!run} aria-label="Play">
          <Icon d="play" /> Play
        </button>
      )}
      <button type="button" onClick={() => onStep(1)} disabled={!run || playhead >= n} aria-label="Step forward one tender">
        <Icon d="fwd" />
      </button>
      <span className="speed" role="group" aria-label="Speed">
        {SPEEDS.map((s) => (
          <button type="button" key={s} aria-pressed={speed === s} onClick={() => onSpeed(s)}>{`${s}x`}</button>
        ))}
      </span>
      <div className="scrub">
        <input type="range" min={0} max={Math.max(n, 1)} value={playhead} disabled={!run} aria-label="Tenders played" onChange={(e) => onScrub(Number(e.target.value))} />
        {run && (
          <div className="ticks" aria-hidden="true">
            {Array.from({ length: Math.max(n - MIN_SCORED_TENDERS + 1, 0) }, (_, k) => (
              <i key={k} className="tick" style={{ left: pos(MIN_SCORED_TENDERS + k) }} />
            ))}
            {fa !== null && <i className="first" style={{ left: pos(fa) }} title={`first alarm at tender ${fa}`} />}
            {verdicts?.slice(0, playhead).map((v, i) => v !== "none" && <i key={i} className={`truthmark ${v}`} data-t={i + 1} style={{ left: pos(i + 1) }} />)}
          </div>
        )}
      </div>
      <span className="clock" aria-live="off">{run ? `tender ${playhead} / ${n}` : "no market yet"}</span>
      <select ref={regulatorRef} aria-label="Regulator shown by the lens" value={regulator} disabled={!run} onChange={(e) => onRegulator(e.target.value)}>
        <optgroup label="Ours">
          {detectors.filter((d) => d.ours).map((d) => (
            <option key={d.name} value={d.name}>{regulatorLabel(d.name)}</option>
          ))}
        </optgroup>
        <optgroup label="Published, credited">
          {detectors.filter((d) => !d.ours).map((d) => (
            <option key={d.name} value={d.name}>{regulatorLabel(d.name)}</option>
          ))}
        </optgroup>
        <option value={ANY_OURS}>{regulatorLabel(ANY_OURS)}</option>
      </select>
      <button type="button" aria-pressed={lens} onClick={onLens} disabled={!run} title="Show where collusion is actually happening (R)">
        Regulator&apos;s lens
      </button>
      <button type="button" onClick={onResults} disabled={!resultsReady}>
        Run results
      </button>
    </div>
  );
}

const verdictClass = (v: TenderVerdict | undefined) => (v && v !== "none" ? `v-${v}` : "");

interface TapeProps {
  run: Run | null;
  upTo: number;
  verdicts: TenderVerdict[] | null;
}

export function Tape({ run, upTo, verdicts }: TapeProps) {
  const lines = run ? tapeLines(run, upTo).slice(-3) : [];
  return (
    <div className="tape" aria-live="polite" aria-label="Tape">
      {!run && <div className="ln">waiting for a market...</div>}
      {lines.map((l) => (
        <div key={`${l.tender}-${l.text}`} className={`ln ${l.kind} ${verdictClass(verdicts?.[l.tender - 1])}`}>
          {l.text}
        </div>
      ))}
    </div>
  );
}

interface StripProps {
  run: Run;
  detectors: DetectorInfo[];
  playhead: number;
  verdicts: TenderVerdict[] | null;
  onJump: (t: number) => void;
}

const ROW_HEIGHT = 11;
const TRUTH_HEIGHT = 4; // pixels above the rows for the lens bar

function verdict(run: Run, name: string, t: number, playhead: number): "hatch" | "unplayed" | "alarm" | "quiet" {
  if (t < MIN_SCORED_TENDERS) return "hatch";
  const score = run.scores[t]?.[name];
  if (t > playhead || !score) return "unplayed";
  return score.alarm ? "alarm" : "quiet";
}

const SAYS = { hatch: "not scored yet (needs 10)", unplayed: "not played yet", alarm: "alarm", quiet: "quiet" };

/** Our detectors' alarms over the whole run as one SVG: a row per detector, a cell per tender. */
export function AlarmStrip({ run, detectors, playhead, verdicts, onJump }: StripProps) {
  const [tip, setTip] = useState<{ t: number; row: number; x: number; y: number } | null>(null);
  const n = run.market.n_tenders;
  const rows = detectors.filter((d) => d.ours);
  const rowUnits = rows.length + TRUTH_HEIGHT / ROW_HEIGHT; // the svg is measured in rows

  const under = (e: MouseEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return null;
    return {
      t: Math.min(n, Math.max(1, Math.floor(((e.clientX - box.left) / box.width) * n) + 1)),
      row: Math.min(rows.length - 1, Math.floor(((e.clientY - box.top) / box.height) * rowUnits - TRUTH_HEIGHT / ROW_HEIGHT)),
    };
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowRight: Math.min(n, playhead + 1), ArrowLeft: Math.max(0, playhead - 1), Home: 0, End: n }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    onJump(to);
  };
  const tipText = (t: { t: number; row: number }) => {
    if (t.row < 0) return verdicts ? `tender ${t.t}: ${t.t > playhead ? "not played yet" : verdictSays[verdicts[t.t - 1]]}` : null;
    const name = rows[t.row].name;
    return `${regulatorLabel(name)} after ${t.t} tenders: ${SAYS[verdict(run, name, t.t, playhead)]}`;
  };
  const tipLine = tip ? tipText(tip) : null;

  return (
    <div
      className="strip"
      role="slider"
      tabIndex={0}
      aria-label="Alarm timeline, one row per detector of ours. Arrow keys move the playhead."
      aria-valuemin={0}
      aria-valuemax={n}
      aria-valuenow={playhead}
      aria-valuetext={`tender ${playhead} of ${n}`}
      onKeyDown={onKey}
    >
      <div className="names" aria-hidden="true">
        {rows.map((d) => (
          <span key={d.name}>{regulatorLabel(d.name)}</span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${n} ${rowUnits}`}
        preserveAspectRatio="none"
        height={rows.length * ROW_HEIGHT + TRUTH_HEIGHT}
        onClick={(e) => {
          const at = under(e);
          if (at) onJump(at.t);
        }}
        onMouseMove={(e) => {
          const at = under(e);
          setTip(at && { ...at, x: e.clientX, y: e.clientY });
        }}
        onMouseLeave={() => setTip(null)}
      >
        {verdicts?.slice(0, playhead).map((v, i) => v !== "none" && <rect key={`truth-${i}`} className={`truth ${v}`} data-t={i + 1} x={i} y={0} width={0.9} height={TRUTH_HEIGHT / ROW_HEIGHT - 0.1} />)}
        {rows.map((d, r) =>
          Array.from({ length: n }, (_, i) => (
            <rect key={`${d.name}-${i}`} className={`cell ${verdict(run, d.name, i + 1, playhead)}`} data-row={d.name} data-t={i + 1} x={i} y={TRUTH_HEIGHT / ROW_HEIGHT + r} width={0.9} height={0.8} />
          )),
        )}
        {playhead >= 1 && <rect className="now" x={playhead - 1} y={0} width={1} height={rowUnits} />}
      </svg>
      {tip && tipLine && (
        <div className="tooltip" style={{ left: tip.x + 12, top: tip.y - 32 }}>
          {tipLine}
        </div>
      )}
    </div>
  );
}
