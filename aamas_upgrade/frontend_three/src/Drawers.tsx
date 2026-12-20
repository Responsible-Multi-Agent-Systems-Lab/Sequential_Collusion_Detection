import type { ReactNode } from "react";

import { bannerState, detectorTitle, OURS } from "./logic";
import { caughtByOurs } from "./store";
import type { Meta, Run, Scoreboard, SimParams } from "./types";

interface FrameProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  hidden?: boolean;
  wide?: boolean; // fills the window instead of a side sheet
}

export function Drawer({ title, onClose, children, hidden, wide }: FrameProps) {
  return (
    <aside className={wide ? "drawer wide" : "drawer"} role="dialog" aria-label={title} hidden={hidden}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="close" onClick={onClose}>
          Close (Esc)
        </button>
      </header>
      <div className="body">{children}</div>
    </aside>
  );
}

const COVER_MECHANISMS = new Set(["cover_bidding", "rotation", "complementary", "partial_fringe", "intermittent"]);
const NICE: Record<string, string> = {
  honest: "honest (no cartel)",
  rotation: "rotation",
  cover_bidding: "cover bidding",
  complementary: "complementary bidding",
  price_fixing: "price fixing",
  partial_fringe: "partial cartel with a fringe",
  noisy_defecting: "noisy / defecting cartel",
  intermittent: "intermittent cartel",
  bid_suppression: "bid suppression",
  uniform_markup: "uniform markup (not identifiable)",
};

interface SetupProps {
  meta: Meta;
  params: SimParams;
  busy: boolean;
  runs: Run[];
  currentId: number | null;
  pinned: number[];
  onChange: (p: SimParams) => void;
  onRun: () => void;
  onPin: (id: number) => void;
}

function Meter({ n }: { n: number | null }) {
  return (
    <span className="meter" aria-label={n === null ? "not scored yet" : `caught by ${n} of 4`}>
      {OURS.map((d, i) => (
        <i key={d} className={n !== null && i < n ? "on" : ""} />
      ))}
    </span>
  );
}

export function SetupSheet({ meta, params, busy, runs, currentId, pinned, onChange, onRun, onPin }: SetupProps) {
  const set = (patch: Partial<SimParams>) => onChange({ ...params, ...patch });
  const mech = meta.mechanisms.find((m) => m.name === params.mechanism);
  const [fMin, fMax] = meta.limits.n_firms;
  const [tMin, tMax] = meta.limits.n_tenders;
  const [sMin, sMax] = meta.limits.cost_spread;
  const cover = params.cover ?? {};
  const setCover = (key: string, v: number) => {
    const next = { ...cover, [key]: v };
    if (key === "infl_lo" && next.infl_hi !== undefined && next.infl_hi < v) next.infl_hi = v;
    if (key === "gap_lo" && next.gap_hi !== undefined && next.gap_hi < v) next.gap_hi = v;
    set({ cover: next });
  };
  const slider = (key: string, label: string, def: number, max: number) => (
    <div className="field" key={key}>
      <label htmlFor={`c-${key}`}>{`${label}: ${(cover[key] ?? def).toFixed(2)}`}</label>
      <input id={`c-${key}`} type="range" min={0} max={max} step={0.01} value={cover[key] ?? def} onChange={(e) => setCover(key, Number(e.target.value))} />
    </div>
  );
  const last = runs.find((r) => r.id === currentId);
  const state = last && last.done ? bannerState(last.market.truth.collusive, caughtByOurs(last) ?? 0) : null;
  return (
    <div>
      <h3>The market</h3>
      <div className="field">
        <label htmlFor="mech">Cartel scheme</label>
        <select id="mech" value={params.mechanism} onChange={(e) => set({ mechanism: e.target.value, cover: null, cartel_size: null })}>
          {meta.mechanisms.map((m) => (
            <option key={m.name} value={m.name}>
              {NICE[m.name] ?? m.name}
            </option>
          ))}
        </select>
        {mech && !mech.in_scope && <p className="notice">Out of scope by design: a common markup looks like higher costs, so no detector can tell.</p>}
      </div>
      <div className="field">
        <label htmlFor="firms">{`Firms: ${params.n_firms}`}</label>
        <input
          id="firms"
          type="range"
          min={fMin}
          max={fMax}
          value={params.n_firms}
          onChange={(e) => {
            const n = Number(e.target.value);
            set({ n_firms: n, cartel_size: params.cartel_size ? Math.min(params.cartel_size, n) : null });
          }}
        />
      </div>
      <div className="field">
        <label htmlFor="tenders">{`Tenders: ${params.n_tenders}`}</label>
        <input id="tenders" type="range" min={tMin} max={tMax} value={params.n_tenders} onChange={(e) => set({ n_tenders: Number(e.target.value) })} />
      </div>
      <div className="field">
        <label htmlFor="spread">{`Cost spread: ${params.cost_spread == null ? "random" : params.cost_spread.toFixed(2)}`}</label>
        <div className="row2">
          <input id="spread" type="range" min={sMin} max={sMax} step={0.01} disabled={params.cost_spread == null} value={params.cost_spread ?? 0.12} onChange={(e) => set({ cost_spread: Number(e.target.value) })} />
          <button type="button" className="btn" onClick={() => set({ cost_spread: params.cost_spread == null ? 0.12 : null })}>
            {params.cost_spread == null ? "Fix a value" : "Use random"}
          </button>
        </div>
      </div>

      {mech?.collusive && (
        <>
          <h3>Play the cartel</h3>
          <div className="field">
            <label htmlFor="size">{`Cartel size: ${params.cartel_size ?? "random"}`}</label>
            <div className="row2">
              <input id="size" type="range" min={2} max={params.n_firms} disabled={params.cartel_size == null} value={params.cartel_size ?? 3} onChange={(e) => set({ cartel_size: Number(e.target.value) })} />
              <button type="button" className="btn" onClick={() => set({ cartel_size: params.cartel_size == null ? 3 : null })}>
                {params.cartel_size == null ? "Fix a value" : "Use random"}
              </button>
            </div>
          </div>
          {COVER_MECHANISMS.has(params.mechanism) && (
            <>
              {slider("infl_lo", "Winner inflation, low", 0.05, 0.5)}
              {slider("infl_hi", "Winner inflation, high", 0.15, 0.5)}
              {slider("gap_lo", "Cover gap, low", 0.02, 0.4)}
              {slider("gap_hi", "Cover gap, high", 0.08, 0.4)}
              <button type="button" className="btn" onClick={() => set({ cover: null })}>
                Use random cartel parameters
              </button>
            </>
          )}
        </>
      )}
      <div className="field">
        <label htmlFor="seed">Seed (the same seed gives the same market)</label>
        <div className="row2">
          <input id="seed" type="number" min={0} value={params.seed} onChange={(e) => set({ seed: Math.max(0, Math.floor(Number(e.target.value) || 0)) })} />
          <button type="button" className="btn" onClick={() => set({ seed: Math.floor(Math.random() * 100000) })}>
            New random seed
          </button>
        </div>
      </div>
      <button type="button" className="btn primary" disabled={busy} onClick={onRun} style={{ width: "100%", marginTop: 10 }}>
        {busy ? "Opening the tender..." : "Run this market"}
      </button>

      {state === "evaded" && (
        <div>
          <span className="evadestamp">EVADED</span>
          <p>The cartel slipped past all four of our detectors at the end of the last run.</p>
        </div>
      )}
      {state === "caught" && <p>Our detectors caught the cartel in the last run.</p>}
      {state === "false_alarm" && <p>False alarm in the last run: an honest market, but at least one of our detectors alarmed. The threshold allows 5% of honest markets.</p>}

      <h3>Runs (pin up to three; the newest pinned run is drawn as a ghost needle)</h3>
      {runs.length === 0 ? (
        <p className="notice">No runs yet.</p>
      ) : (
        <table className="runs">
          <thead>
            <tr>
              <th>#</th>
              <th>scheme</th>
              <th>cartel</th>
              <th>caught</th>
              <th>pin</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id} style={{ fontWeight: r.id === currentId ? 700 : 400 }}>
                <td>{r.id}</td>
                <td>{r.params.mechanism}</td>
                <td>{r.market.truth.collusive ? r.market.truth.members.length : "none"}</td>
                <td>
                  <Meter n={caughtByOurs(r)} />
                </td>
                <td>
                  <button type="button" className="btn" aria-pressed={pinned.includes(r.id)} onClick={() => onPin(r.id)}>
                    {pinned.includes(r.id) ? "pinned" : "pin"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

interface DetectorDrawerProps {
  name: string;
  run: Run | null;
  scoreboard: Scoreboard | null;
  credited: boolean;
}

export function DetectorDetail({ name, run, scoreboard, credited }: DetectorDrawerProps) {
  const pts = run
    ? Object.keys(run.scores)
        .map(Number)
        .sort((a, b) => a - b)
        .map((t) => ({ t, s: run.scores[t][name] }))
        .filter((p) => p.s)
    : [];
  const auc = scoreboard?.simulated_macro_auc[name];
  let svg: ReactNode = <p className="notice">No scores yet: the detector needs 10 tenders.</p>;
  if (pts.length > 0 && run) {
    const vals = pts.flatMap((p) => [p.s.score, p.s.threshold]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = hi - lo || 1;
    const x = (t: number) => 20 + ((t - 10) / Math.max(run.market.n_tenders - 10, 1)) * 460;
    const y = (v: number) => 100 - ((v - lo) / span) * 84;
    svg = (
      <svg className="trace" viewBox="0 0 500 120" role="img" aria-label={`${name} score after each tender against its alarm threshold`}>
        <line x1={20} x2={480} y1={y(pts[0].s.threshold)} y2={y(pts[0].s.threshold)} stroke="var(--stamp)" strokeDasharray="5 3" />
        <polyline fill="none" stroke="var(--ink)" strokeWidth={1.6} points={pts.map((p) => `${x(p.t)},${y(p.s.score)}`).join(" ")} />
        {pts.map((p) => (
          <circle key={p.t} cx={x(p.t)} cy={y(p.s.score)} r={3} fill={p.s.alarm ? "var(--stamp)" : "var(--paper-3)"} stroke="var(--ink)" />
        ))}
      </svg>
    );
  }
  return (
    <div>
      <p>
        {credited
          ? "A published idea, re-implemented by us on the same features. It is credited to its authors and is not their code."
          : "One of our four detectors, trained on simulated markets only."}
      </p>
      <h3>Score after each tender (dashed = alarm threshold)</h3>
      {svg}
      <h3>How it did in the project</h3>
      <p>
        {auc !== undefined
          ? `Macro leave-one-mechanism-out AUC on simulated validation markets: ${auc.toFixed(3)} (read from the logged results).`
          : "The simulated result is not available."}
      </p>
      <p>
        {credited
          ? "On the real Brazil, Italy and Japan tenders the project's best method was a simple published bid-spread screen, not our detectors."
          : "On the real Brazil, Italy and Japan tenders none of our detectors beat the simple published bid-spread screen."}
      </p>
    </div>
  );
}

export function ScoreboardBody({ scoreboard }: { scoreboard: Scoreboard | null }) {
  if (!scoreboard) return <p className="notice">Loading the scoreboard...</p>;
  const sim = Object.entries(scoreboard.simulated_macro_auc)
    .map(([name, auc]) => ({ name, auc, ours: OURS.includes(name) }))
    .sort((a, b) => b.auc - a.auc);
  const countries = ["brazil", "italy", "japan"];
  const methods = scoreboard.real ? [...new Set(Object.keys(scoreboard.real).map((k) => k.split("|")[0]))] : [];
  return (
    <div>
      <h3>Simulated markets: macro leave-one-mechanism-out AUC (validation, 10 seeds)</h3>
      {sim.map((d) => (
        <div className="bar" key={d.name}>
          <span>{detectorTitle(d.name)}</span>
          <span style={{ background: "var(--rule-soft)" }}>
            <div className={`fill ${d.ours ? "ours" : ""}`} style={{ width: `${Math.max(d.auc - 0.4, 0) * 200}%` }} />
          </span>
          <span>{d.auc.toFixed(3)}</span>
        </div>
      ))}
      <p className="notice">Orange: ours. Blue: published methods, re-implemented by us. The bar starts at AUC 0.40.</p>
      <h3>Real tenders</h3>
      {scoreboard.real ? (
        <table className="runs">
          <thead>
            <tr>
              <th>method</th>
              {countries.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {methods.map((m) => (
              <tr key={m}>
                <td>{m}</td>
                {countries.map((c) => (
                  <td key={c}>{scoreboard.real![`${m}|${c}`]?.toFixed(3) ?? "-"}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="notice">Real-tender scores are withheld in this build until the dataset licence has been checked. In the project report the simple published coefficient-of-variation screen beat all of our detectors on the three real datasets.</p>
      )}
    </div>
  );
}

export function AboutBody() {
  return (
    <div>
      <h3>What this is</h3>
      <p>A testbed for bid rigging in repeated first-price procurement tenders. Firms with persistent identities bid in a sequence of tenders against a public cost estimate. A cartel scheme can be imposed on some of them. A detector sees only what a buyer sees: every bid, who placed it, and the public estimate.</p>
      <h3>What it can and cannot show</h3>
      <ul>
        <li>On simulated markets, our four detectors lead nine published methods that we re-implemented (macro AUC 0.848 to 0.864 against 0.806 or lower).</li>
        <li>On real tenders from Brazil, Italy and Japan, none of our detectors beat the published coefficient-of-variation screen. We report this as it is.</li>
        <li>Four of the eight schemes stay below AUC 0.85 when held out: partial cartels inside a competitive fringe, bid suppression, noisy or defecting cartels, and intermittent cartels at unseen cost spreads.</li>
        <li>Uniform-markup collusion cannot be identified from bids alone; it is in the menu as a control.</li>
        <li>Cartels are imposed by us, not equilibrium behaviour, and the alarm threshold calibrated on simulated markets did not carry over to real data.</li>
      </ul>
      <h3>Reading the instruments</h3>
      <ul>
        <li>Each needle shows how far a detector&apos;s score is from its alarm line, scaled per detector. Exact numbers are printed under the dial.</li>
        <li>A detector needs 10 tenders before it can score. Until then it says so.</li>
        <li>&quot;Scored in N ms&quot; is the real server time for that tender. The scores come from the server, never from the animation.</li>
      </ul>
      <h3>Credits</h3>
      <p>Published methods and the coefficient-of-variation screen are not ours; the published methods are our re-implementations, not the authors&apos; code. The real datasets are from García Rodríguez et al. (2022), Automation in Construction 133, 104047.</p>
    </div>
  );
}
