import { memo, useMemo, useState } from "react";

import { type Beats, easeOut, flightState } from "./choreography";
import { verdictBands, type BandKind } from "./logic";
import type { TenderVerdict } from "./metrics";
import type { Run } from "./types";

export const W = 1000;
export const H = 520;
const PAD_TOP = 40;
const PAD_BOTTOM = 26;
const LANE_X = 134; // where sealed bids leave their lanes
const TABLE_X = 168;
const TABLE_W = 250;
const HIST_X = 450;
const HIST_W = 535;

export interface Geometry {
  yRatio: (r: number) => number;
  yLane: (j: number) => number;
  xHist: (i: number) => number;
  xTable: (rank: number) => number;
  lo: number;
  hi: number;
}

/** Layout of the stage for one market: ratio axis, lane rows, history columns. */
export function geometry(run: Run): Geometry {
  const { bids, estimate, n_firms, n_tenders } = run.market;
  let lo = 1;
  let hi = 1;
  bids.forEach((row, i) =>
    row.forEach((b) => {
      if (b === null) return;
      lo = Math.min(lo, b / estimate[i]);
      hi = Math.max(hi, b / estimate[i]);
    }),
  );
  const pad = (hi - lo) * 0.07 || 0.05;
  lo -= pad;
  hi += pad;
  const span = H - PAD_TOP - PAD_BOTTOM;
  return {
    lo,
    hi,
    yRatio: (r) => PAD_TOP + ((hi - r) / (hi - lo)) * span,
    yLane: (j) => PAD_TOP + ((j + 0.5) / n_firms) * span,
    xHist: (i) => HIST_X + ((i + 0.5) / n_tenders) * HIST_W,
    xTable: (rank) => TABLE_X + 14 + ((rank - 1) % 6) * ((TABLE_W - 28) / 5),
  };
}

export function niceTicks(lo: number, hi: number): number[] {
  const step = hi - lo > 1.2 ? 0.25 : hi - lo > 0.6 ? 0.1 : 0.05;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

interface Tip {
  x: number;
  y: number;
  lines: string[];
}

const BAND_FILL: Record<BandKind, string> = {
  caught: "url(#hatch-caught)",
  missed: "url(#collusion-hatch)",
  pending: "url(#collusion-hatch)",
  false_alarm: "url(#hatch-false-alarm)",
  warmup: "url(#hatch-warmup)",
};

interface HistoryProps {
  run: Run;
  playhead: number;
  lens: boolean;
  verdicts: TenderVerdict[] | null;
  pinnedFirm: number | null;
  g: Geometry;
  onTip: (t: Tip | null) => void;
}

const History = memo(function History({ run, playhead, lens, verdicts, pinnedFirm, g, onTip }: HistoryProps) {
  const m = run.market;
  const members = useMemo(() => new Set(m.truth.members), [m]);
  const bands = verdicts ? verdictBands(verdicts, playhead) : [];
  const dots: JSX.Element[] = [];
  const thread: string[] = [];
  for (let i = 0; i < playhead; i++) {
    const wins = m.winners[i];
    m.bids[i].forEach((b, j) => {
      if (b === null) return;
      const r = b / m.estimate[i];
      const x = g.xHist(i);
      const y = g.yRatio(r);
      if (pinnedFirm === j) thread.push(`${x},${y}`);
      const isMember = lens && members.has(j);
      dots.push(
        <circle
          key={`${i}-${j}`}
          cx={x}
          cy={y}
          r={wins === j ? 4.2 : 3.2}
          fill={isMember ? "var(--stamp)" : "var(--graphite)"}
          fillOpacity={pinnedFirm !== null && pinnedFirm !== j ? 0.25 : isMember ? 0.95 : 0.6}
          stroke={wins === j ? "var(--ink)" : "none"}
          strokeWidth={1.4}
          onMouseMove={(e) =>
            onTip({
              x: e.clientX,
              y: e.clientY,
              lines: [`firm F${j + 1}  tender ${i + 1}`, `bid ${b.toFixed(2)}  (${r.toFixed(3)} x estimate)`, wins === j ? "won this tender" : "lost this tender"],
            })
          }
          onMouseLeave={() => onTip(null)}
        />,
      );
    });
  }
  return (
    <g>
      {bands.map((b) => (
        <rect key={b.from} className={`truth-band verdict-${b.kind}`} x={HIST_X + ((b.from - 0.5) / m.n_tenders) * HIST_W} y={PAD_TOP - 6} width={((b.to - b.from) / m.n_tenders) * HIST_W} height={H - PAD_TOP - PAD_BOTTOM + 12} fill={BAND_FILL[b.kind]} />
      ))}
      {thread.length > 1 && <polyline points={thread.join(" ")} fill="none" stroke="var(--ink)" strokeWidth={1.2} strokeDasharray="3 2" />}
      {dots}
    </g>
  );
});

interface Props {
  run: Run;
  playhead: number;
  elapsed: number;
  beats: Beats | null; // the tender being played, if any
  lens: boolean;
  verdicts: TenderVerdict[] | null;
  pinnedFirm: number | null;
  reduced: boolean;
  onPinFirm: (firm: number) => void;
}

const bez = (a: number, c: number, b: number, u: number) => (1 - u) * (1 - u) * a + 2 * (1 - u) * u * c + u * u * b;

export default function Stage({ run, playhead, elapsed, beats, lens, verdicts, pinnedFirm, reduced, onPinFirm }: Props) {
  const m = run.market;
  const g = useMemo(() => geometry(run), [run]);
  const [tip, setTip] = useState<Tip | null>(null);
  const members = useMemo(() => new Set(m.truth.members), [m]);
  const wins = useMemo(() => {
    const w = new Array(m.n_firms).fill(0) as number[];
    for (let i = 0; i < playhead; i++) w[m.winners[i]]++;
    return w;
  }, [m, playhead]);
  const ticks = useMemo(() => niceTicks(g.lo, g.hi), [g]);
  const cur = beats ? playhead : null;
  const bidding = new Set(beats ? beats.flights.map((f) => f.firm) : []);
  const noticeU = beats ? easeOut(elapsed / Math.max(beats.noticeDur, 1)) : 0;

  return (
    <>
      <svg className="stage" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Market stage: ${m.n_firms} firms, tender ${Math.min(playhead + 1, m.n_tenders)} of ${m.n_tenders}`}>
        <text className="zone-title" x={8} y={22}>Firms</text>
        <text className="zone-title" x={TABLE_X} y={22}>Sealed bids, this tender</text>
        <text className="zone-title" x={HIST_X} y={22}>History (bid / public estimate)</text>
        <defs>
          <pattern id="collusion-hatch" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={6} height={6} fill="var(--stamp)" fillOpacity={0.08} />
            <line x1={0} y1={0} x2={0} y2={6} stroke="var(--stamp)" strokeOpacity={0.4} strokeWidth={1.5} />
          </pattern>
          <pattern id="hatch-caught" width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={6} height={6} fill="var(--caught)" fillOpacity={0.1} />
            <path d="M0 0V6M0 0H6" stroke="var(--caught)" strokeOpacity={0.55} strokeWidth={1.2} fill="none" />
          </pattern>
          <pattern id="hatch-false-alarm" width={6} height={5} patternUnits="userSpaceOnUse">
            <rect width={6} height={5} fill="var(--false-alarm)" fillOpacity={0.1} />
            <line x1={0} y1={2.5} x2={6} y2={2.5} stroke="var(--false-alarm)" strokeOpacity={0.8} strokeWidth={1.5} />
          </pattern>
          <pattern id="hatch-warmup" width={6} height={6} patternUnits="userSpaceOnUse">
            <rect width={6} height={6} fill="var(--ink-2)" fillOpacity={0.06} />
            <circle cx={3} cy={3} r={1} fill="var(--ink-2)" fillOpacity={0.5} />
          </pattern>
        </defs>
        <line x1={TABLE_X - 8} x2={TABLE_X - 8} y1={PAD_TOP - 8} y2={H - PAD_BOTTOM + 6} stroke="var(--ink)" />
        <line x1={HIST_X - 10} x2={HIST_X - 10} y1={PAD_TOP - 8} y2={H - PAD_BOTTOM + 6} stroke="var(--ink)" />

        {ticks.map((t) => (
          <g key={t}>
            <line x1={TABLE_X - 8} x2={W - 12} y1={g.yRatio(t)} y2={g.yRatio(t)} stroke="var(--rule)" strokeWidth={0.6} />
            <text x={TABLE_X - 12} y={g.yRatio(t) + 3} textAnchor="end">{t.toFixed(2)}</text>
          </g>
        ))}
        <line x1={TABLE_X - 8} x2={W - 12} y1={g.yRatio(1)} y2={g.yRatio(1)} stroke="var(--ink)" strokeWidth={1.4} strokeDasharray="6 3" />
        <text x={W - 14} y={g.yRatio(1) - 4} textAnchor="end" style={{ fill: "var(--ink)" }}>public estimate = 1.00</text>

        {Array.from({ length: m.n_firms }, (_, j) => {
          const y = g.yLane(j);
          const dark = beats !== null && !bidding.has(j) && !reduced;
          const member = lens && members.has(j);
          return (
            <g key={j} opacity={dark ? 0.35 : 1} style={{ transition: "opacity 0.25s" }}>
              {pinnedFirm === j && <rect x={4} y={y - 9} width={LANE_X - 2} height={18} fill="var(--ink)" fillOpacity={0.1} />}
              <line x1={58} x2={LANE_X} y1={y} y2={y} stroke={member ? "var(--stamp)" : "var(--rule)"} strokeWidth={member ? 2 : 1} strokeDasharray={member ? "" : "2 3"} />
              <text className="lane-label" x={8} y={y + 4} style={{ fill: member ? "var(--stamp)" : undefined, fontWeight: pinnedFirm === j ? 700 : 400 }} onClick={() => onPinFirm(j)}>
                {m.labels?.[j] ?? `F${j + 1}`}
              </text>
              {wins[j] > 0 && <text x={36} y={y + 4}>{`w${wins[j]}`}</text>}
            </g>
          );
        })}

        <History run={run} playhead={playhead} lens={lens} verdicts={verdicts} pinnedFirm={pinnedFirm} g={g} onTip={setTip} />

        {beats && cur !== null && cur < m.n_tenders && (
          <g>
            <g transform={`translate(${TABLE_X + 4},${PAD_TOP + 6}) scale(${0.85 + 0.15 * noticeU})`} opacity={noticeU}>
              <rect x={0} y={0} width={104} height={22} fill="var(--paper-3)" stroke="var(--stamp)" strokeWidth={2} transform="rotate(-3)" />
              <text x={8} y={15} style={{ fill: "var(--stamp)", fontWeight: 700, letterSpacing: "0.08em" }}>{`TENDER ${cur + 1}`}</text>
            </g>
            <text x={TABLE_X + 112} y={PAD_TOP + 18} opacity={noticeU} style={{ fill: "var(--ink)" }}>{`estimate ${m.estimate[cur].toFixed(1)}`}</text>
            {beats.flights.map((fl, k) => {
              const st = reduced ? { phase: elapsed >= fl.landAt ? "open" : "waiting", u: 1 } : flightState(fl, elapsed);
              if (st.phase === "waiting") return null;
              const x0 = LANE_X;
              const y0 = g.yLane(fl.firm);
              const tx = g.xTable(fl.rank);
              const ty = g.yRatio(fl.ratio);
              const hx = g.xHist(cur);
              const settle = beats.settleAt > beats.evalAt ? easeOut((elapsed - beats.evalAt) / (beats.settleAt - beats.evalAt)) : 1;
              const flyU = st.phase === "flying" ? easeOut(st.u) : 1;
              const cx = (x0 + tx) / 2;
              const cy = Math.min(y0, ty) - 46 - (k % 3) * 14;
              const px = st.phase === "flying" ? bez(x0, cx, tx, flyU) : tx + (hx - tx) * settle;
              const py = st.phase === "flying" ? bez(y0, cy, ty, flyU) : ty;
              const isMember = lens && members.has(fl.firm);
              const isWinner = beats.winner === fl.firm && elapsed >= beats.winnerAt;
              const ringU = isWinner ? easeOut((elapsed - beats.winnerAt) / (160 * (beats.duration / 2400))) : 0;
              const showRank = elapsed >= beats.winnerAt && settle < 0.6;
              const flip = st.phase === "opening" ? st.u : 1;
              const label = (fl.ratio).toFixed(3);
              return (
                <g
                  key={fl.firm}
                  transform={`translate(${px},${py})`}
                  onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, lines: [`firm F${fl.firm + 1}  tender ${cur + 1}`, `bid ${(fl.ratio * m.estimate[cur]).toFixed(2)}  (${label} x estimate)`, `rank ${fl.rank} of ${beats.flights.length}${isWinner ? "  winner" : ""}`] })}
                  onMouseLeave={() => setTip(null)}
                >
                  {st.phase === "flying" || (st.phase === "opening" && flip < 0.5) ? (
                    <g transform={`rotate(${st.phase === "flying" ? (1 - flyU) * -16 : 0}) scale(1,${st.phase === "opening" ? Math.max(1 - 2 * flip, 0.02) : 1})`}>
                      <rect x={-9} y={-6} width={18} height={12} fill="var(--paper-3)" stroke="var(--ink)" strokeWidth={1.2} />
                      <polyline points="-9,-6 0,1 9,-6" fill="none" stroke="var(--ink)" strokeWidth={1.1} />
                      <circle cx={0} cy={1} r={2} fill="var(--stamp)" />
                    </g>
                  ) : (
                    <g transform={`scale(1,${st.phase === "opening" ? Math.min((flip - 0.5) * 2, 1) : 1})`}>
                      <circle r={4.6} fill={isMember ? "var(--stamp)" : "var(--graphite)"} stroke="var(--paper-3)" strokeWidth={1} />
                    </g>
                  )}
                  {st.phase !== "flying" && settle < 0.5 && (
                    <>
                      <text x={9} y={3} opacity={1 - settle * 2}>{label}</text>
                      {showRank && <text x={-11} y={3} textAnchor="end" opacity={1 - settle} style={{ fill: "var(--ink)", fontWeight: 700 }}>{`#${fl.rank}`}</text>}
                    </>
                  )}
                  {isWinner && <circle r={10} fill="none" stroke="var(--stamp)" strokeWidth={2} strokeDasharray={62.8} strokeDashoffset={62.8 * (1 - ringU)} transform="rotate(-90)" opacity={1 - settle * 0.7} />}
                </g>
              );
            })}
          </g>
        )}
      </svg>
      {tip && (
        <div className="tooltip" style={{ left: tip.x + 14, top: tip.y + 14 }} role="status">
          {tip.lines.map((l) => (
            <div key={l}>{l}</div>
          ))}
        </div>
      )}
    </>
  );
}
