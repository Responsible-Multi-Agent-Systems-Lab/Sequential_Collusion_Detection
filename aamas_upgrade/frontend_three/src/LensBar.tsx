import { lensLegend } from "./logic";
import { lensSummary } from "./metrics";
import type { Run } from "./types";

const KEY: { word: string; cls: string; means: string }[] = [
  { word: "CAUGHT", cls: "caught", means: "collusion is active and the regulator alarmed" },
  { word: "MISSED", cls: "missed", means: "collusion is active and the regulator stayed quiet" },
  { word: "FALSE ALARM", cls: "false-alarm", means: "no collusion, and the regulator alarmed" },
  { word: "NOT SCORED", cls: "warmup", means: "collusion is active before the tenth tender, when detectors start to score" },
];

interface Props {
  run: Run;
  regulator: string;
  playhead: number;
}

/** What the lens colours mean, and how the chosen regulator did on the tenders played so far. */
export default function LensBar({ run, regulator, playhead }: Props) {
  return (
    <div className="lensbar">
      <div className="lensrow">
        <ul className="lenskey" aria-label="Lens key">
          {KEY.map((k) => (
            <li key={k.word} title={k.means}>
              <i className={`sw ${k.cls}`} aria-hidden="true" />
              {k.word}
            </li>
          ))}
        </ul>
        <span className="caution">An alarm is a market-level verdict after that many tenders, not a verdict on that tender.</span>
      </div>
      <div className="lensrow">
        <span className="what">{lensLegend(run, playhead)}</span>
        <span className="how">{lensSummary(run, regulator, playhead)}</span>
      </div>
    </div>
  );
}
