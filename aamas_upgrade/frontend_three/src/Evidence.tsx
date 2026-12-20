import { easeOut } from "./choreography";
import type { Run } from "./types";

interface Props {
  run: Run;
  index: number | null; // 0-based tender whose screens to show
  progress: number; // 0 to 1: numbers count up while the evidence beat plays
}

const NAMES: [string, string][] = [
  ["cv", "spread (CV)"],
  ["gap", "gap"],
  ["rd", "relative distance"],
];

export default function Evidence({ run, index, progress }: Props) {
  const s = run.screens;
  const n = run.market.n_tenders;
  if (index === null || index < 0) return <div className="evidence">Evidence from each tender&apos;s own bids appears here as it is opened.</div>;
  if (!s) return <div className="evidence">Reading this tender&apos;s own bids...</div>;
  const rank = s.cv_rank[index];
  const flagged = rank !== null && rank <= Math.ceil(n / 10);
  const u = easeOut(progress);
  return (
    <div className="evidence" aria-label="Evidence from this tender's own bids">
      <span className="mono">{`tender ${index + 1}`}</span>
      {NAMES.map(([key, label]) => {
        const v = s.screens[key]?.[index];
        return (
          <span className="e" key={key}>
            <i>{label}</i>
            <b>{v === null || v === undefined ? "n/a" : (v * u).toFixed(3)}</b>
          </span>
        );
      })}
      <span className={`rank ${flagged ? "flag" : ""}`} title="1 = tightest bids in the market">
        {rank === null ? "CV rank n/a (fewer than 3 bids)" : `CV rank ${rank} of ${n}${flagged ? " - tightest tenth" : ""}`}
      </span>
    </div>
  );
}
