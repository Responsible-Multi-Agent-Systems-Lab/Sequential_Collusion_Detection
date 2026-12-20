import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import AcrossTab from "./AcrossTab";
import { MIN_SCORED_TENDERS } from "./choreography";
import { confusion, finalVerdict, firstAlarm, regulatorLabel, regulatorList, scoredTenders, type FirstAlarm, type LedgerEntry } from "./metrics";
import RocTab from "./RocTab";
import Tabs from "./Tabs";
import type { DetectorInfo, Run } from "./types";

interface RateProps {
  hits: number;
  total: number;
  none: string; // what to say when there is nothing to take a rate of
  kind: "caught" | "alarm";
}

function RateCell({ hits, total, none, kind }: RateProps) {
  if (total === 0) return <td className="none">{none}</td>;
  const share = hits / total;
  return (
    <td>
      <span className="rate">
        <span>{`${hits} of ${total} (${Math.round(share * 100)}%)`}</span>
        <svg className="rbar" viewBox="0 0 100 6" preserveAspectRatio="none" aria-hidden="true">
          <rect className="track" width={100} height={6} />
          <rect className={`fill ${kind}`} width={share * 100} height={6} />
        </svg>
      </span>
    </td>
  );
}

interface Props {
  run: Run;
  detectors: DetectorInfo[];
  regulator: string;
  autoOpen: boolean;
  sim: Record<string, number> | null; // logged macro AUC on simulated markets
  real: Record<string, number> | undefined; // logged tender-level AUC on real tenders
  ledger: LedgerEntry[];
  onRegulator: (name: string) => void;
  onAutoOpen: (on: boolean) => void;
  onShow: () => void;
  onClose: () => void;
}

/** What each regulator caught and missed in the run that just finished, tender by tender. */
function firstAlarmText(f: FirstAlarm): string {
  if (f.kind === "at") return `tender ${f.tender}, +${f.delay}`;
  return { never: "never", "no-collusion": "no collusion", unscored: "-" }[f.kind];
}

interface CaughtProps {
  run: Run;
  detectors: DetectorInfo[];
  regulator: string;
  onRegulator: (name: string) => void;
}

function CaughtTab({ run, detectors, regulator, onRegulator }: CaughtProps) {
  const scored = scoredTenders(run);
  const collusive = scored.filter((t) => run.market.truth.active[t - 1]).length;
  const summary =
    scored.length === 0
      ? `No tender was scored (detectors start at tender ${MIN_SCORED_TENDERS}).`
      : `${scored.length} of ${run.market.n_tenders} tenders were scored (detectors start at tender ${MIN_SCORED_TENDERS}): collusion was active in ${collusive} of them and not in ${scored.length - collusive}.`;
  return (
    <div>
      <p>{summary}</p>
      <table className="restable">
        <thead>
          <tr>
            <th>Regulator</th>
            <th title="collusion active, alarm">TP</th>
            <th title="collusion active, no alarm">FN</th>
            <th title="no collusion, alarm">FP</th>
            <th title="no collusion, no alarm">TN</th>
            <th>TPR</th>
            <th>FPR</th>
            <th>At the end</th>
            <th>First alarm</th>
          </tr>
        </thead>
        <tbody>
          {regulatorList(detectors).map((name) => {
            const c = confusion(run, name);
            const end = finalVerdict(run, name);
            return (
              <tr key={name} aria-current={name === regulator ? "true" : undefined}>
                <th scope="row">
                  <button type="button" onClick={() => onRegulator(name)}>
                    {regulatorLabel(name)}
                  </button>
                </th>
                <td className="num">{c.tp}</td>
                <td className="num">{c.fn}</td>
                <td className="num">{c.fp}</td>
                <td className="num">{c.tn}</td>
                <RateCell hits={c.tp} total={c.tp + c.fn} none="no collusive tenders" kind="caught" />
                <RateCell hits={c.fp} total={c.fp + c.tn} none="no honest tenders" kind="alarm" />
                <td className={end ? "verdict alarm" : "verdict"}>{end === null ? "-" : end ? "ALARM" : "quiet"}</td>
                <td>{firstAlarmText(firstAlarm(run, name))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="notice">
        TP: collusion active and an alarm. FN: active, no alarm. FP: no collusion, an alarm. TN: no collusion, no alarm. TPR is TP out of the collusive tenders; FPR is FP out of the honest ones. At the end: whether the regulator alarms after the last tender. First alarm: the first tender at or after the cartel began on which it alarmed; +N counts tenders after the later of the cartel&apos;s start and tender 10, the first scored tender. Each scored tender is one case: the alarm after that many tenders against whether collusion was active in that tender. Cases from one run are not independent.
      </p>
    </div>
  );
}

export default function ResultsDialog({ run, detectors, regulator, autoOpen, sim, real, ledger, onRegulator, onAutoOpen, onShow, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState("caught");
  useEffect(() => ref.current?.focus(), []);

  // The dialog is modal: the desk's own shortcuts must not fire behind it, and Tab stays inside.
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === "Escape") {
      onClose();
      return;
    }
    if (e.key !== "Tab" || !ref.current) return;
    const items = [...ref.current.querySelectorAll<HTMLElement>("button:not(:disabled), input")].filter((el) => !el.closest("[hidden]"));
    const first = items[0];
    const last = items[items.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === ref.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && at === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} className="results" role="dialog" aria-modal="true" aria-label="Run results" tabIndex={-1} onKeyDown={onKey}>
        <header>
          <div>
            <h2>Run results</h2>
            <span className="mono">{`run #${run.id} - ${run.params.mechanism.replace("_", " ")} - seed ${run.params.seed}`}</span>
          </div>
          <button type="button" className="close" onClick={onClose}>
            Close (Esc)
          </button>
        </header>
        <Tabs
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "caught", label: "Caught and missed (this run)", node: <CaughtTab run={run} detectors={detectors} regulator={regulator} onRegulator={onRegulator} /> },
            { id: "roc", label: "ROC and AUC (this run)", node: <RocTab run={run} detectors={detectors} regulator={regulator} /> },
            { id: "across", label: "Across runs", node: <AcrossTab run={run} detectors={detectors} ledger={ledger} sim={sim} real={real} /> },
          ]}
        />
        <footer>
          <label>
            <input type="checkbox" checked={autoOpen} onChange={(e) => onAutoOpen(e.target.checked)} /> Open after each run
          </label>
          <button type="button" className="btn primary" onClick={onShow}>
            Show on the desk
          </button>
        </footer>
      </div>
    </div>
  );
}
