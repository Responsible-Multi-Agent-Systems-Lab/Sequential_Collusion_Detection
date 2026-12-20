import { useState } from "react";

import { detectorTitle, OURS } from "./logic";
import type { RealCountry, RealSummary } from "./types";
import type { Load } from "./useLoad";

export const COUNTRIES = ["italy", "brazil", "japan"] as const;
const pct = (x: number) => `${Math.round(100 * x)}%`;

export interface MethodRow {
  method: string;
  kind: "ours" | "cv" | "credited";
  auc: number;
}

/** Pure: the logged tender-level AUCs of one country, best first, each marked ours / the CV screen / other credited. */
export function methodRows(scores: Record<string, number>, country: string): MethodRow[] {
  const rows: MethodRow[] = [];
  for (const [key, auc] of Object.entries(scores)) {
    const [method, c] = key.split("|");
    if (c !== country) continue;
    const kind: MethodRow["kind"] = OURS.includes(method) ? "ours" : method.startsWith("CV screen") ? "cv" : "credited";
    rows.push({ method: detectorTitle(method), kind, auc });
  }
  return rows.sort((a, b) => b.auc - a.auc);
}

/** Pure: one plain sentence comparing our best detector with the CV screen on this country's real tenders. */
export function comparisonSentence(rows: MethodRow[]): string {
  const ours = rows.filter((r) => r.kind === "ours");
  const cv = rows.find((r) => r.kind === "cv");
  if (!ours.length || !cv) return "";
  const best = ours.reduce((a, b) => (b.auc > a.auc ? b : a));
  const verdict = best.auc > cv.auc ? "above" : best.auc < cv.auc ? "below" : "level with";
  return `Our best detector here is ${best.method} at AUC ${best.auc.toFixed(3)}, ${verdict} the published CV screen at ${cv.auc.toFixed(3)}.`;
}

/** The window with the highest (or lowest) labelled-collusive share; the first on ties. */
export function pickWindow(c: RealCountry, which: "most" | "least"): number {
  const shares = c.window_collusive_share;
  const target = which === "most" ? Math.max(...shares) : Math.min(...shares);
  return shares.indexOf(target);
}

interface Props {
  load: Load<RealSummary>;
  onRetry: () => void;
  onPlay: (country: string, start: number) => void;
  busy: boolean;
}

/** "Real tenders": Italy, Brazil and Japan. Pick a country and a 30-tender window and play it on the desk. */
export default function RealTenders({ load, onRetry, onPlay, busy }: Props) {
  const [country, setCountry] = useState<string>("italy");
  const [index, setIndex] = useState<Record<string, number>>({});

  const note = (
    <p className="notice">
      These are real bids from three prosecuted cases, from the supplementary file of García Rodríguez, Rodríguez-Montequín, Ballesteros-Pérez, Love and Signor (2022). The article is reported as open access under CC BY-NC-ND 4.0 by university repositories; the licence of the data file itself is not verified. The files stay on this computer and firm numbers are the file&apos;s own IDs. &quot;Labelled collusive&quot; is the source&apos;s label, not ours.
    </p>
  );

  if (load.status === "loading") return <div>{note}<p>Reading the real tenders...</p></div>;
  if (load.status === "failed")
    return (
      <div>
        {note}
        <p className="error">The real tenders could not be loaded: {load.error}</p>
        <button type="button" className="btn primary" onClick={onRetry}>Retry</button>
      </div>
    );
  const s = load.value;
  if (!s.available || !s.countries)
    return (
      <div>
        {note}
        <p className="error">The real-tender files were not found{s.data_dir ? ` in ${s.data_dir}` : ""}.</p>
        <p className="notice">Put the extracted CSV files there, or set the environment variable BIDRIG_REAL_DATA to the folder that holds them, then restart the backend and press Retry. The files are not part of the repository.</p>
        <button type="button" className="btn primary" onClick={onRetry}>Retry</button>
      </div>
    );

  const c = s.countries[country];
  const k = Math.min(index[country] ?? pickWindow(c, "most"), c.window_starts.length - 1);
  const start = c.window_starts[k];
  const share = c.window_collusive_share[k];
  const rows = methodRows(s.scores ?? {}, country);
  const sentence = comparisonSentence(rows);
  const setK = (v: number) => setIndex((m) => ({ ...m, [country]: v }));

  return (
    <div>
      {note}
      <div className="tabs" role="group" aria-label="Country">
        {COUNTRIES.map((n) => (
          <button key={n} type="button" aria-pressed={n === country} className={n === country ? "tab on" : "tab"} onClick={() => setCountry(n)}>
            {s.countries![n].title}
          </button>
        ))}
      </div>
      <table className="runs">
        <tbody>
          <tr><th>tenders</th><td>{c.tenders}</td></tr>
          <tr><th>bids</th><td>{c.bids}</td></tr>
          <tr><th>firms</th><td>{c.firms}</td></tr>
          <tr><th>auction</th><td>{c.format}</td></tr>
          <tr><th>labelled collusive</th><td>{pct(c.collusive_tender_share)} of tenders</td></tr>
        </tbody>
      </table>

      <h3>Play a window on the desk</h3>
      <div className="field">
        <label htmlFor="real-window">{`Window ${k + 1} of ${c.window_starts.length}: tenders ${start + 1} to ${start + c.window}, ${Math.round(share * c.window)} of ${c.window} labelled collusive`}</label>
        <input id="real-window" type="range" min={0} max={c.window_starts.length - 1} step={1} value={k} onChange={(e) => setK(Number(e.target.value))} />
      </div>
      <div className="row2">
        <button type="button" className="btn" onClick={() => setK(pickWindow(c, "most"))}>Most labelled-collusive window</button>
        <button type="button" className="btn" onClick={() => setK(pickWindow(c, "least"))}>Least labelled-collusive window</button>
      </div>
      <button type="button" className="btn primary" disabled={busy} onClick={() => onPlay(country, start)} style={{ width: "100%", marginTop: 8 }}>
        {busy ? "Loading the window..." : "Play this window on the desk"}
      </button>
      <p className="notice">
        Our detectors score every firm in the window. The desk draws the 20 firms that bid most often plus one lane for all the others. A window played for the first time takes about a minute to score; replays are instant.
      </p>

      <h3>How the detectors did on {c.title}</h3>
      {rows.length === 0 ? (
        <p className="notice">The logged results are not available.</p>
      ) : (
        <>
          <table className="runs">
            <thead>
              <tr><th>method</th><th>whose</th><th>AUC</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.method}>
                  <td>{r.method}</td>
                  <td>{r.kind === "ours" ? "ours" : r.kind === "cv" ? "published CV screen (credited)" : "published or per-tender method (credited)"}</td>
                  <td>{r.auc.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {sentence && <p>{sentence}</p>}
          <p className="notice">Tender-level AUC from the logged real-data runs, with each country held out in turn. Small samples (Brazil has 101 tenders). The detectors were trained on simulated markets only.</p>
        </>
      )}
    </div>
  );
}
