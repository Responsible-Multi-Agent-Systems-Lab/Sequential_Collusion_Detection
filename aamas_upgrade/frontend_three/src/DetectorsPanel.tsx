import { OURS } from "./logic";

export interface DetectorFact {
  name: string; // as the backend names it
  label: string;
  ours: boolean;
  learns: boolean;
  short: string; // one line for a table cell
  how: string;
}

/** What each detector does, from the code's own descriptions. "Learns" means it is fitted to data (with or without labels);
 *  the fixed screens only pick the direction of one statistic (higher or lower is suspicious) on simulated tuning data. */
export const FACTS: DetectorFact[] = [
  { name: "full_signal_boosting", label: "Full-Signal Boosting", ours: true, learns: true, short: "Boosted trees on four signal groups", how: "Gradient-boosted model on four groups of signals: literature screens, dependence between firms, change over time, sequential evidence. Trained on simulated markets." },
  { name: "single_null_boosting", label: "Single-Null Boosting", ours: true, learns: true, short: "Same model without within-firm dependence signals", how: "The same model without the dependence columns that are standardised against the within-firm null." },
  { name: "logistic_dependence", label: "Logistic Dependence", ours: true, learns: true, short: "Logistic regression on standardised signals", how: "L2 logistic regression on standardised signals; the signal subset and the penalty were chosen once on the validation split (validation-tuned)." },
  { name: "bandit_selected_boosting", label: "Bandit-Selected Boosting", ours: true, learns: true, short: "A bandit picks signal groups, then boosted trees", how: "A bandit (successive halving) picks which signal groups to use, then a gradient-boosted model is fitted on them." },
  { name: "pub:ml_screens", label: "ml_screens", ours: false, learns: true, short: "Boosted trees on the literature screens only", how: "Our adaptation of machine learning on screen statistics: gradient boosting on the literature screens only." },
  { name: "pub:mixture_cluster", label: "mixture_cluster", ours: false, learns: true, short: "Unsupervised mixture model on the screens", how: "Our adaptation of an unsupervised mixture model on the screens (idea of Silveira et al., 2022). Ignores the labels." },
  { name: "pub:isolation_forest", label: "isolation_forest", ours: false, learns: true, short: "Unsupervised isolation forest on the screens", how: "An unsupervised isolation forest on the screens, as an anomaly-detection baseline. Ignores the labels." },
  { name: "pub:variance_screen", label: "variance_screen", ours: false, learns: false, short: "Coefficient of variation of bids; low is suspicious", how: "The market's coefficient of variation of bids is the score. Low variation is suspicious." },
  { name: "pub:relative_distance", label: "relative_distance", ours: false, learns: false, short: "Mean relative-distance screen of the market", how: "The market's mean relative-distance screen is the score." },
  { name: "pub:benford", label: "benford", ours: false, learns: false, short: "Benford-law chi-square statistic of the bids", how: "The Benford-law chi-square statistic of the bids is the score." },
  { name: "pub:randomisation_groups", label: "randomisation_groups", ours: false, learns: false, short: "One group-based statistic of our signal table", how: "One group-based statistic of our signal table (bl_cd_group) is the score." },
  { name: "pub:cobidding_network", label: "cobidding_network", ours: false, learns: false, short: "One co-bidding network statistic of our signal table", how: "One co-bidding network statistic of our signal table (bl_wk_group) is the score." },
  { name: "pub:bayesian_sequential", label: "bayesian_sequential", ours: false, learns: false, short: "Largest hidden-state posterior of a sequential model", how: "The largest hidden-state posterior of a sequential model over the tenders (seq_hmm_max) is the score." },
];

export const COUNTRIES = ["italy", "brazil", "japan"] as const;
export const CV_KEY = "CV screen (credited)";

const auc = (x: number | undefined) => (x === undefined ? "-" : x.toFixed(3));

/** Pure: the best simulated AUC among the learning and among the fixed detectors, as one plain sentence. */
export function simSentence(sim: Record<string, number>): string {
  const best = (learns: boolean) => {
    const rows = FACTS.filter((f) => f.learns === learns && sim[f.name] !== undefined);
    if (!rows.length) return null;
    return rows.reduce((a, b) => (sim[b.name] > sim[a.name] ? b : a));
  };
  const l = best(true);
  const f = best(false);
  if (!l || !f) return "";
  return `On simulated markets the best learning detector is ${l.label} (AUC ${sim[l.name].toFixed(3)}) and the best fixed screen is ${f.label} (AUC ${sim[f.name].toFixed(3)}).`;
}

/** Pure: on one country's real tenders, the best learning detector among ours against the fixed CV screen. */
export function realSentence(real: Record<string, number>, country: string): string {
  const cv = real[`${CV_KEY}|${country}`];
  const ours = OURS.map((n) => ({ n, v: real[`${n}|${country}`] })).filter((x) => x.v !== undefined);
  if (cv === undefined || !ours.length) return "";
  const best = ours.reduce((a, b) => (b.v > a.v ? b : a));
  return `${country[0].toUpperCase()}${country.slice(1)}: the fixed CV screen scores ${cv.toFixed(3)}, our best learning detector ${best.n} ${best.v.toFixed(3)}.`;
}

interface Props {
  kind: "learning" | "fixed";
  sim: Record<string, number> | null;
  real: Record<string, number> | undefined;
}

/** A table of the detectors that learn from data, or of the fixed-rule screens, with logged AUCs. */
export default function DetectorsPanel({ kind, sim, real }: Props) {
  const rows = FACTS.filter((f) => f.learns === (kind === "learning"));
  const learning = kind === "learning";
  return (
    <div className="detpanel">
      <p>
        {learning
          ? "These detectors are fitted to data: all four of ours are supervised (they see which simulated markets are collusive), and the credited ones are one supervised model and two unsupervised ones. Because they learn, they can be retrained on what a cartel does; the arms race tests exactly that."
          : "These detectors apply one fixed statistic of the market as the score. Nothing is learned except the direction (higher or lower is suspicious), which is picked on simulated tuning data. They cannot be retrained, so a cartel that finds their blind spot keeps it."}
      </p>
      <ul className="detcards" aria-label={learning ? "Learning detectors" : "Non-learning detectors"}>
        {rows.map((f) => (
          <li key={f.name} className="detcard">
            <div className="dethead">
              <strong>{f.label}</strong>
              <span className="chip quiet">{f.ours ? "ours" : "credited, our adaptation"}</span>
            </div>
            <p>{f.how}</p>
            <div className="detaucs">
              <span>{`simulated ${auc(sim?.[f.name])}`}</span>
              {COUNTRIES.map((c) => (
                <span key={c}>{`${c} ${auc(real?.[`${f.name}|${c}`])}`}</span>
              ))}
            </div>
          </li>
        ))}
        {!learning && (
          <li className="detcard">
            <div className="dethead">
              <strong>CV screen</strong>
              <span className="chip quiet">published (credited)</span>
            </div>
            <p>The coefficient of variation of the bids in each tender is the score, applied tender by tender. Not one of our detectors.</p>
            <div className="detaucs">
              <span>simulated -</span>
              {COUNTRIES.map((c) => (
                <span key={c}>{`${c} ${auc(real?.[`${CV_KEY}|${c}`])}`}</span>
              ))}
            </div>
          </li>
        )}
      </ul>
      {sim && simSentence(sim) && <p>{simSentence(sim)}</p>}
      {real && COUNTRIES.map((c) => (realSentence(real, c) ? <p key={c}>{realSentence(real, c)}</p> : null))}
      <p className="notice">
        "Simulated" is the macro leave-one-mechanism-out AUC on simulated validation markets, from the logged literature comparison. The country numbers are tender-level real AUCs, from the logged real-data runs; a dash means that detector was not run on the real tenders (or the real-tender files are not available). The detectors are trained on simulated markets only.
      </p>
    </div>
  );
}
