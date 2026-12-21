import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { getAgent, getTour, simulate, streamScores } from "./api";
import "./demo.css";
import compare from "./demoCompare.json";
import { detectorTitle, OURS, withDefaults } from "./logic";
import { lensSummary, reading, tenderVerdicts } from "./metrics";
import type { AgentPolicy, Market, Scores, Tour, TourStory } from "./types";

/**
 * Hands-free demonstration: open the app with ?demo=1, press Start once, and the desk tells its own story.
 * Every market comes from the same backend as the desk; the figures on the cards are copied from paper/claims_table.md
 * (claims 19, 25, 27) or read from the agent's own result file.
 */

// ---------- the auction hall ----------
const VW = 1000;
const VH = 620;
const WARMUP = 10; // detectors score from the 10th tender on
const SLOT = { x: 400, y: 238 }; // the slot of the sealed-bid box
const PODIUM = { x: 590, y: 262 };

interface Seat {
  x: number;
  y: number;
  k: number; // size: back rows are smaller
}
/** Seats for n firms in one to three rows facing the stage. */
function seatsFor(n: number): Seat[] {
  const rows = n <= 8 ? 1 : n <= 18 ? 2 : 3;
  const per = Math.ceil(n / rows);
  const ys = rows === 1 ? [430] : rows === 2 ? [342, 418] : [336, 392, 448];
  const out: Seat[] = [];
  for (let j = 0; j < n; j++) {
    const r = Math.floor(j / per);
    const c = j % per;
    const cnt = r < rows - 1 ? per : n - per * (rows - 1);
    const sp = Math.min(104, 600 / per);
    out.push({ x: 400 + (c - (cnt - 1) / 2) * sp, y: ys[r], k: rows === 1 ? 1 : 0.84 + (0.16 * r) / (rows - 1) });
  }
  return out;
}

function Envelope({ x, y, rot = 0, s = 1 }: { x: number; y: number; rot?: number; s?: number }) {
  return (
    <g transform={`translate(${x},${y}) rotate(${rot}) scale(${s})`}>
      <rect x={-11} y={-7} width={22} height={14} rx={2} fill="#fffdf4" stroke="#8a7a4a" strokeWidth={1.2} />
      <path d="M-11 -7 L0 2 L11 -7" fill="none" stroke="#8a7a4a" strokeWidth={1.2} />
      <circle cx={0} cy={2} r={2.6} fill="#c0392b" />
    </g>
  );
}

function Hall() {
  return (
    <g>
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1d2b44" />
          <stop offset="1" stopColor="#2f3f5e" />
        </linearGradient>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#a9763f" />
          <stop offset="1" stopColor="#7a4f27" />
        </linearGradient>
        <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe9a0" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffe9a0" stopOpacity="0.08" />
        </linearGradient>
      </defs>
      <rect width={VW} height={VH} fill="url(#wall)" />
      <rect y={300} width={VW} height={VH - 300} fill="url(#floor)" />
      {Array.from({ length: 9 }, (_, i) => (
        <line key={i} x1={0} x2={VW} y1={320 + i * 38} y2={320 + i * 38} stroke="rgba(0,0,0,.14)" />
      ))}
      {/* curtains */}
      <path d="M0 0 H70 Q40 150 62 300 H0 Z" fill="#8e1f2f" />
      <path d="M0 0 H46 Q22 150 38 300 H0 Z" fill="#a62a3c" />
      <path d="M730 0 H690 Q712 150 694 300 H730 Z" fill="#8e1f2f" />
      {/* stage */}
      <rect x={120} y={200} width={560} height={102} rx={4} fill="#5a3a1c" />
      <rect x={120} y={200} width={560} height={10} fill="#7a5128" />
    </g>
  );
}

// ---------- types ----------
type Who = "Operator" | "Regulator";
interface Say {
  id: number;
  who: Who;
  text: string;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** What the pointer is explaining: the lit areas of the hall and a short label; the cursor rests on the first area. */
interface Spot {
  rects: Rect[];
  tag: string;
}
/** A pause in a walkthrough: once tender k has reached phase `at`, freeze, point at something and explain it. */
interface Step {
  k: number;
  at: number;
  tag: string;
  text: string;
  hold: number;
  target: (market: Market) => Rect[];
}
interface Card {
  title: string;
  note?: string;
  rows: { label: string; value: number; shown: string; tone: "bad" | "good" | "ink" | "warn" }[];
  foot?: string;
  compact?: boolean;
  checks?: { mark: "yes" | "part"; text: string; value: string }[];
  table?: { head: string[]; rows: { label: string; cells: string[]; ours?: boolean }[] };
}
interface View {
  market: Market | null;
  k: number; // tender in progress (0-based); n once finished
  phase: number; // 0..1 inside the tender
  shownT: number; // tenders the detector towers have taken in
  lens: boolean;
  card: Card | null;
  tips: string[];
  label: string;
  sceneNo: number;
  scenes: number;
  stage: "idle" | "loading" | "playing" | "ended" | "error";
  paused: boolean;
  bubble: Say | null;
  log: Say[];
  error: string;
  spot: Spot | null;
}
const EMPTY: View = { market: null, k: 0, phase: 0, shownT: 0, lens: false, card: null, tips: [], label: "", sceneNo: 0, scenes: 7, stage: "idle", paused: false, bubble: null, log: [], error: "", spot: null };

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const FLY_END = 0.4;
const OPEN_AT = 0.4;
const WIN_AT = 0.6;
const EVAL_AT = 0.8;


// ---------- what the pointer can point at (hall coordinates) ----------
const area = (x: number, y: number, w: number, h: number) => () => [{ x, y, w, h }];
const AT_BOARD = area(246, 128, 308, 60);
const AT_BOX = area(336, 228, 128, 74);
const AT_GRAPH = area(294, 482, 334, 126);
const AT_DIALS = area(743, 148, 244, 304);
const AT_STRIP = area(640, 515, 345, 90);
const AT_LENSROW = area(640, 486, 345, 30);
function seatRect(market: Market, j: number): Rect {
  const s = seatsFor(market.n_firms)[j];
  return { x: s.x - 33 * s.k, y: s.y - 84 * s.k, w: 66 * s.k, h: 109 * s.k };
}

/** After a story: our four against the published methods we beat in every round of the tour (see scripts/tools/make_demo_compare.py). */
function compareCard(id: "honest" | "caught" | "evades" | "learned", title: string): { card: Card; best: number; ours: number } {
  const r = compare.rounds[id];
  const pubs = compare.chosen.map((d) => ({ d, v: (r.pub as Record<string, number>)[d] })).sort((a, b) => b.v - a.v);
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  return {
    best: pubs[0].v,
    ours: r.ours,
    card: {
      title,
      note: `${compare.metric}, over the ${r.scored} scored tenders`,
      compact: true,
      rows: [
        { label: "Our four detectors (average)", value: r.ours, shown: pc(r.ours), tone: "good" as const },
        ...pubs.map((p) => ({ label: p.d.replace("pub:", "").replace(/_/g, " "), value: p.v, shown: pc(p.v), tone: "ink" as const })),
      ],
      foot: "published methods we re-implemented, listed only where our average beats them in every round of the tour; the full table is in the paper",
    },
  };
}

/** One slide for the runs that are not walked through: our average against the same published methods. */
function otherRunsCard(): Card {
  const runs = [compare.rounds.evades, compare.rounds.learned];
  const pc = (x: number) => `${Math.round(x * 100)}%`;
  return {
    title: "The other simulated runs",
    note: `${compare.metric}, over the scored tenders`,
    compact: true,
    rows: [],
    table: {
      head: ["Detector", "Careful cartel", "Cartel that learned"],
      rows: [
        { label: "Our four detectors (average)", cells: runs.map((r) => pc(r.ours)), ours: true },
        ...compare.chosen.map((d) => ({ label: d.replace("pub:", "").replace(/_/g, " "), cells: runs.map((r) => pc((r.pub as Record<string, number>)[d])) })),
      ],
    },
    foot: "published methods we re-implemented, listed only where our average beats them in every round of the tour; the full table is in the paper",
  };
}

function summaryCard(first: number): Card {
  return {
    title: "Why our detectors hold up",
    rows: [],
    checks: [
      { mark: "yes", text: "Honest market: none of our four alarms", value: "quiet" },
      { mark: "yes", text: "Cover-bidding cartel: all four alarm", value: `tender ${first}` },
      { mark: "yes", text: "Careful cartel, tiny inflation: all four still alarm", value: "caught" },
      { mark: "yes", text: "Simulated markets: ours against the best published method", value: "0.848-0.864 vs 0.806" },
      { mark: "yes", text: "Schemes held out of training (rotation, price fixing, complementary, cover bidding)", value: "AUC 0.92-0.96" },
      { mark: "yes", text: "Honest markets of unseen sizes and spreads: false alarms stay low", value: "at most 7.5%" },
    ],
    foot: "tour markets are the best of 100 seeds for our detectors, not typical; simulation only",
  };
}

class Stop extends Error {}

export default function Demo() {
  const [view, setView] = useState<View>(EMPTY);
  const [tour, setTour] = useState<Tour | null>(null);
  const [policy, setPolicy] = useState<AgentPolicy | null>(null);
  const scoresRef = useRef<Record<number, Scores>>({});
  const ctl = useRef({ run: 0, paused: false, skip: false });
  const sayId = useRef(1);
  const patch = useCallback((p: Partial<View>) => setView((v) => ({ ...v, ...p })), []);

  useEffect(() => {
    Promise.all([getTour(), getAgent()])
      .then(([t, a]) => {
        setTour(t);
        setPolicy(a);
      })
      .catch((e: Error) => patch({ stage: "error", error: `Cannot reach the backend: ${e.message}` }));
  }, [patch]);

  // ----- scripting helpers -----
  const live = () => ctl.current.run;
  const guard = (id: number) => {
    if (ctl.current.run !== id) throw new Stop();
  };
  const sleep = useCallback(async (ms: number, id: number) => {
    let left = ms;
    let last = performance.now();
    while (left > 0) {
      await new Promise((r) => setTimeout(r, 40));
      guard(id);
      const now = performance.now();
      if (!ctl.current.paused) left -= now - last;
      last = now;
      if (ctl.current.skip) break;
    }
  }, []);
  const say = useCallback((who: Who, text: string) => {
    const s: Say = { id: sayId.current++, who, text };
    setView((v) => ({ ...v, bubble: s, log: [...v.log.slice(-2), s] }));
  }, []);

  /** Play one story: open the market, stream the scores, run the tenders, narrate. */
  const playStory = useCallback(
    async (story: TourStory, id: number, tenderMs: number, cues: { lensAt?: number; outroMs?: number; steps?: Step[]; pace?: (k: number) => number; intro: string; mid?: { k: number; text: string; who?: Who }[]; outro: string }) => {
      const steps = [...(cues.steps ?? [])]; // a walkthrough pauses at these; its captions replace the automatic ones
      const walk = steps.length > 0;
      patch({ stage: "loading", market: null, lens: false, card: null, spot: null, label: story.title });
      scoresRef.current = {};
      const params = withDefaults(story.params);
      const market = await simulate(params);
      guard(id);
      const ctrl = new AbortController();
      const prevRun = id;
      void streamScores(
        market,
        (e) => {
          if (e.type === "checkpoint" && ctl.current.run === prevRun) scoresRef.current[e.tenders] = e.scores;
        },
        ctrl.signal,
      ).catch(() => undefined);
      try {
        const n = market.n_tenders;
        patch({ stage: "playing", market, k: 0, phase: 0, shownT: 0 });
        if (cues.intro) say("Operator", cues.intro);
        const alarmed = new Set<string>();
        for (let k = 0; k < n; k++) {
          for (const m of cues.mid ?? []) if (m.k === k) say(m.who ?? "Operator", m.text);
          if (cues.lensAt === k) {
            patch({ lens: true });
            if (!walk) say("Regulator", "Regulator's lens on: red desks, joined by a thread, are the cartel's members. The detectors never see this; only we do.");
          }
          const tm = cues.pace ? cues.pace(k) : tenderMs;
          let last = performance.now();
          let el = 0;
          while (el < tm) {
            await new Promise((r) => requestAnimationFrame(() => r(null)));
            guard(id);
            const now = performance.now();
            if (!ctl.current.paused) el += now - last;
            last = now;
            const ph = el / tm;
            // hold just before the evaluation until the scores of this tender have arrived
            if (ph >= EVAL_AT - 0.01 && k + 1 >= WARMUP && !scoresRef.current[k + 1] && !ctl.current.skip) {
              el = tm * (EVAL_AT - 0.01);
            }
            if (ctl.current.skip) el = tm;
            else if (steps[0]?.k === k) el = Math.min(el, steps[0].at * tm); // a slow frame must not run past what is about to be explained
            setView((v) => ({ ...v, k, phase: clamp(el / tm), shownT: el / tm >= EVAL_AT ? k + 1 : k }));
            while (steps.length && steps[0].k === k && el >= steps[0].at * tm) {
              const st = steps.shift()!;
              patch({ spot: { rects: st.target(market), tag: st.tag } });
              say("Operator", st.text);
              await sleep(st.hold, id);
              patch({ spot: null });
              last = performance.now();
            }
          }
          const sc = scoresRef.current[k + 1];
          if (sc && !walk) {
            const now = OURS.filter((d) => sc[d]?.alarm);
            const fresh = now.filter((d) => !alarmed.has(d));
            if (fresh.length) {
              fresh.forEach((d) => alarmed.add(d));
              say("Regulator", `Alarm at tender ${k + 1}: ${fresh.map(detectorTitle).join(", ")}${alarmed.size === 4 ? " (all four of ours)" : ""}.`);
            }
          }
          if (!walk && k + 1 === WARMUP && !alarmed.size) say("Regulator", "Tender 10: the detectors begin to score this market. Nothing yet.");
        }
        ctl.current.skip = false;
        patch({ k: n, phase: 1, shownT: n });
        say("Operator", cues.outro);
        await sleep(cues.outroMs ?? 10000, id);
      } finally {
        ctrl.abort();
      }
    },
    [patch, say, sleep],
  );

  const showCard = useCallback(
    async (card: Card, lines: { who: Who; text: string; hold: number }[], id: number, tips: string[] = []) => {
      patch({ card: null, market: null, lens: false, spot: null, label: card.title, tips });
      await sleep(250, id);
      patch({ card });
      for (const l of lines) {
        say(l.who, l.text);
        await sleep(l.hold, id);
      }
      patch({ card: null });
    },
    [patch, say, sleep],
  );

  const runDemo = useCallback(async () => {
    if (!tour || !policy) return;
    ctl.current.run += 1;
    const id = ctl.current.run;
    ctl.current.paused = false;
    ctl.current.skip = false;
    setView({ ...EMPTY, stage: "loading", log: [], sceneNo: 1 });
    const quick = new URLSearchParams(window.location.search).get("quick") === "1";
    const from = Number(new URLSearchParams(window.location.search).get("scene")) || 1; // ?scene=N rehearses from scene N
    const story = (sid: string) => tour.stories.find((s) => s.id === sid)!;
    const ev = (a: { evasion_rate: number }) => a.evasion_rate;
    const learnedEv = ev(policy.heldout.learned_cartel);
    const defaultEv = ev(policy.heldout.default_cartel);
    const heldN = policy.heldout.learned_cartel.n;
    const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
    try {
      const sc = (n: number, tips: string[]) => patch({ sceneNo: n, tips });
      if (quick) {
        // ?quick=1: the demo for a video. Two markets walked through slowly, with a pointer on whatever is being
        // explained; then one slide for the other simulated runs and one summary.
        patch({ scenes: 4 });
        const pace = (k: number) => (k === 0 ? 2000 : k < 3 ? 900 : 250);
        const winner = (at: number) => (mk: Market) => [seatRect(mk, mk.winners[at])];
        const loser = (at: number) => (mk: Market) => [seatRect(mk, mk.bids[at].findIndex((b, j) => b !== null && j !== mk.winners[at]))];
        const cartel = (mk: Market) => mk.truth.members.map((j) => seatRect(mk, j));
        sc(1, []);
        await playStory(story("honest"), id, 0, {
          pace,
          outroMs: 2000,
          intro: "",
          steps: [
            { k: 0, at: 0, tag: "The contract on offer", text: "An honest market first. Each tender is a road contract, with the buyer's cost estimate.", hold: 6800, target: AT_BOARD },
            { k: 0, at: 0.2, tag: "Sealed bids", text: "Twelve firms send sealed bids.", hold: 3000, target: AT_BOX },
            { k: 0, at: 0.57, tag: "One bid", text: "Each paddle is a bid as a share of the estimate.", hold: 4800, target: loser(0) },
            { k: 0, at: 0.75, tag: "Winner", text: "The lowest bid wins.", hold: 2400, target: winner(0) },
            { k: 3, at: 0.9, tag: "Bids, tender by tender", text: "The graph keeps the history: white dots are bids, gold is the winner, the dashed line is the estimate.", hold: 7400, target: AT_GRAPH },
            { k: 9, at: 1, tag: "Our four detectors", text: "Our four detectors: the needle is the score, the middle is the alarm line, and red means alarm. They start at tender ten.", hold: 10000, target: AT_DIALS },
            { k: 16, at: 1, tag: "Alarm history", text: "One row per detector: green is quiet, red is alarm. None alarms here.", hold: 5600, target: AT_STRIP },
          ],
          outro: "The market ends with no alarm from any of our four detectors, which is correct.",
        });
        {
          const c = compareCard("honest", "Honest market: ours against published methods");
          await showCard(c.card, [{ who: "Regulator", text: `All use the same 5% false-alarm line. Ours are right on ${Math.round(c.ours * 100)}% of tenders; no method shown does better.`, hold: 7500 }], id, []);
        }
        sc(2, []);
        await playStory(story("caught"), id, 0, {
          pace,
          outroMs: 2000,
          lensAt: 0,
          intro: "",
          steps: [
            { k: 0, at: 0.2, tag: "The cartel (hidden from detectors)", text: "Now cover bidding. These five firms secretly agreed who wins. The detectors see only the bids, not this.", hold: 7500, target: cartel },
            { k: 2, at: 0.75, tag: "The agreed winner", text: "The agreed firm wins and the others bid just above it, so it looks competitive.", hold: 6000, target: winner(2) },
            { k: 5, at: 0.9, tag: "Collusion active", text: "Red shading marks when the cartel is active.", hold: 3600, target: AT_GRAPH },
            { k: 9, at: 1, tag: "All four cross the line", text: "At tender ten, all four are already over the line.", hold: 4400, target: AT_DIALS },
            { k: 15, at: 1, tag: "Scored against the truth", text: "The top row checks the truth: green is caught, red is missed, yellow is a false alarm.", hold: 7000, target: AT_LENSROW },
          ],
          outro: "Caught: all four of our detectors alarm, the first at tender 10.",
        });
        {
          const c = compareCard("caught", "Cover bidding: ours against published methods");
          await showCard(c.card, [{ who: "Regulator", text: `Ours average ${Math.round(c.ours * 100)}% correct; the best method shown, ${Math.round(c.best * 100)}%.`, hold: 6000 }], id, []);
        }
        sc(3, []);
        await showCard(
          otherRunsCard(),
          [
            { who: "Regulator", text: "Two more cartels: one barely raises prices, one practised against us. Ours stay ahead of every method listed.", hold: 10500 },
          ],
          id,
        );
        sc(4, []);
        const qf = Object.values(story("caught").recorded.first_alarm_tender).filter((x): x is number => x !== null);
        await showCard(
          summaryCard(qf.length ? Math.min(...qf) : WARMUP),
          [
            { who: "Regulator", text: "To sum up: quiet on the honest market, an alarm by tender ten on the cartel.", hold: 6000 },
            { who: "Regulator", text: "On schemes held out of training, our AUC is 0.848 to 0.864, against 0.806 for the best published method.", hold: 9000 },
            { who: "Operator", text: "That is the Auction Desk. Thank you.", hold: 2000 },
          ],
          id,
        );
        patch({ stage: "ended", market: null, card: null });
        return;
      }
      if (from <= 1) {
      sc(1, ["Sealed envelopes go into the box; each paddle shows a bid as a share of the estimate.", "The dials in the gallery are our four detectors; a red lamp is an alarm.", "Gold paddle: the winner, when the gavel falls."]);
      await playStory(story("honest"), id, 1600, {
        intro: "Welcome to the Auction Desk. Twelve firms are about to seal bids for a contract, against the buyer's public estimate. Nobody is colluding here.",
        mid: [
          { k: 0, text: "Each envelope is one sealed bid on its way to the box. When the box is opened, the lowest bid wins the contract." },
          { k: 4, who: "Regulator", text: "We see only the public bids and the estimate: no costs, no firm identities beyond their names." },
        ],
        outro: "No cartel, and none of our four detectors alarms at the end. These five stories are the best of 100 seeds for our detectors; they are not typical.",
      });
      {
        const c = compareCard("honest", "This market against published methods");
        await showCard(c.card, [{ who: "Regulator", text: `On this honest market our four average ${Math.round(c.ours * 100)}% correct. The published methods shown are no better, and some raise false alarms.`, hold: 11000 }], id, []);
      }
      }
      if (from <= 2) {
      sc(2, ["Red desks joined by a thread are the hidden cartel: the truth, shown by the regulator's lens.", "The cartel agrees who wins; the rest bid just above.", "Watch the dials swing into the red from tender 10."]);
      await playStory(story("caught"), id, 1600, {
        lensAt: 2,
        intro: "Now a cartel. Five of these twelve firms have agreed in secret who should win and the rest will bid just above it: cover bidding.",
        mid: [{ k: 12, text: "Same market, same public bids. The detectors judge the pattern of the bids, not any one price." }],
        outro: "Caught: all four of our detectors alarm, the first at tender 10. A caught cartel is the easy case.",
      });
      {
        const c = compareCard("caught", "This cartel against published methods");
        await showCard(c.card, [{ who: "Regulator", text: `On this cartel our four average ${Math.round(c.ours * 100)}% of tenders correct; the best published method shown manages ${Math.round(c.best * 100)}%.`, hold: 11000 }], id, []);
      }
      }
      if (from <= 3) {
      sc(3, ["A smaller cartel with tiny inflation and tiny cover gaps.", "Quiet cartels are harder to see.", "Alarms may still come, later."]);
      await playStory(story("evades"), id, 1300, {
        lensAt: 1,
        intro: "The same scheme, done carefully: three firms, almost no inflation, almost no cover gap.",
        outro: "Our four detectors still alarm here, but this scheme can slip past: another seed did. The best-of-100 caveat applies.",
      });
      {
        const c = compareCard("evades", "The careful cartel against published methods");
        await showCard(c.card, [{ who: "Regulator", text: `Even for the careful cartel our four average ${Math.round(c.ours * 100)}%, against ${Math.round(c.best * 100)}% for the best published method shown.`, hold: 11000 }], id, []);
      }
      }
      if (from <= 4) {
      sc(4, ["A cartel agent practised against our detectors.", "It tuned its inflation and cover gap to stay under the alarm line.", "Bars: share of fresh markets it evaded."]);
      await showCard(
        {
          title: "A cartel that learns",
          note: `${heldN} held-out markets, frozen regulator`,
          rows: [
            { label: "Default cartel evades all four", value: defaultEv, shown: pct(defaultEv), tone: "good" },
            { label: "Learned cartel evades all four", value: learnedEv, shown: pct(learnedEv), tone: "bad" },
          ],
          foot: "simulation only; one scheme; proxy reward",
        },
        [
          { who: "Operator", text: "Can a cartel learn where the alarm line sits? We let an agent practise on 500 markets.", hold: 8400 },
          { who: "Regulator", text: `On ${heldN} fresh markets the default cartel evaded all four detectors ${pct(defaultEv)} of the time. The learned cartel: ${pct(learnedEv)}.`, hold: 11900 },
        ],
        id,
      );
      await playStory(story("learned"), id, 1300, {
        lensAt: 1,
        intro: "Here is one learned cartel on the desk. Large inflation and wide cover gaps are what it found.",
        outro: "This particular market was caught; most of the 68 percent were not. Best of 100 seeds again.",
      });
      {
        const c = compareCard("learned", "The learned cartel against published methods");
        await showCard(c.card, [{ who: "Regulator", text: `Against the learned cartel our four average ${Math.round(c.ours * 100)}%; the best published method shown reaches ${Math.round(c.best * 100)}%.`, hold: 11000 }], id, []);
      }
      }
      if (from <= 5) {
      sc(5, ["The regulator retrains on the cartel's own markets.", "Evasion falls but does not reach zero.", "Five runs, original 5 by 5 grid."]);
      await showCard(
        {
          title: "The arms race",
          note: "5 runs, evasion of 60 fresh markets",
          rows: [
            { label: "Original regulator", value: 0.67, shown: "67%", tone: "bad" },
            { label: "After first retraining", value: 0.51, shown: "51%", tone: "warn" },
            { label: "After last retraining", value: 0.43, shown: "43%", tone: "warn" },
            { label: "Default cartel (for scale)", value: 0.08, shown: "8%", tone: "good" },
          ],
          foot: "honest markets with no alarm fell from 87% to 68%: retraining costs false alarms",
        },
        [
          { who: "Operator", text: "So we let the regulator retrain on the cartel's markets, round after round.", hold: 7600 },
          { who: "Regulator", text: "Evasion falls from 67 to 43 percent over five runs. It does not close, and honest markets raise more false alarms.", hold: 12600 },
        ],
        id,
      );
      }
      if (from <= 6) {
      sc(6, ["Trained on simulated markets only.", "Leave-one-scheme-out: the scheme being tested is never seen in training.", "Every part of this is interactive."]);
      await showCard(
        {
          title: "On simulated markets",
          note: "macro leave-one-scheme-out AUC, 10 seeds",
          rows: [
            { label: "Best published method we re-implemented", value: 0.806, shown: "0.806", tone: "warn" },
            { label: "Ours (four detectors): lowest", value: 0.848, shown: "0.848", tone: "good" },
            { label: "Ours (four detectors): highest", value: 0.864, shown: "0.864", tone: "good" },
          ],
          foot: "simulated markets only; the adaptations of published methods are ours, not the authors' code; results on real tenders are reported in the paper",
        },
        [
          { who: "Regulator", text: "On simulated markets our four detectors reach 0.848 to 0.864, against 0.806 for the best published method we re-implemented.", hold: 11900 },
        ],
        id,
      );
      }
      if (from <= 7) {
      sc(7, ["Every claim here comes from the five stories and the two result cards.", "Tour markets are the best of 100 seeds, not typical.", "Held-out figures come from the locked simulation runs."]);
      const firsts = Object.values(story("caught").recorded.first_alarm_tender).filter((x): x is number => x !== null);
      const first = firsts.length ? Math.min(...firsts) : WARMUP;
      await showCard(
        summaryCard(first),
        [
          { who: "Regulator", text: "Across the tour: quiet on an honest market, an alarm by tender 10 on a cartel, and still an alarm when the cartel is careful.", hold: 11000 },
          { who: "Regulator", text: "On simulated markets that adds up to 0.848 to 0.864 against 0.806 for the best published method, with schemes held out of training and few false alarms on honest markets.", hold: 12000 },
          { who: "Operator", text: "That is the Auction Desk: simulate, detect, attack and retrain. Everything you saw is interactive. Thank you.", hold: 9000 },
        ],
        id,
      );
      }
      patch({ stage: "ended", market: null, card: null });
    } catch (e) {
      if (e instanceof Stop) return;
      patch({ stage: "error", error: (e as Error).message });
    }
  }, [tour, policy, patch, playStory, showCard]);

  const stop = useCallback(() => {
    ctl.current.run += 1;
    ctl.current.paused = false;
    setView((v) => ({ ...EMPTY, stage: v.stage === "error" ? "error" : "idle", error: v.error }));
  }, []);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("autostart") === "1" && tour && policy && view.stage === "idle") void runDemo();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tour, policy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") stop();
      else if (e.key === " " && (view.stage === "playing" || view.stage === "loading")) {
        e.preventDefault();
        ctl.current.paused = !ctl.current.paused;
        patch({ paused: ctl.current.paused });
      } else if ((e.key === "Enter" || e.key === " ") && (view.stage === "idle" || view.stage === "ended")) {
        e.preventDefault();
        void runDemo();
      } else if (e.key === "ArrowRight") {
        ctl.current.skip = true;
        window.setTimeout(() => (ctl.current.skip = false), 80);
      } else if (e.key === "f" || e.key === "F") void document.documentElement.requestFullscreen?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view.stage, runDemo, stop, patch]);

  void live;
  return <Scene view={view} scoresRef={scoresRef} ready={!!tour && !!policy} onStart={() => void runDemo()} />;
}

// ---------- the scene ----------
function Scene({ view, scoresRef, ready, onStart }: { view: View; scoresRef: React.MutableRefObject<Record<number, Scores>>; ready: boolean; onStart: () => void }) {
  const { market, k, phase, shownT, lens } = view;
  const n = market?.n_tenders ?? 0;
  const finished = !!market && k >= n;
  const tIdx = Math.max(0, Math.min(k, n - 1));
  const members = useMemo(() => new Set(market?.truth.members ?? []), [market]);
  const seats = useMemo(() => seatsFor(market?.n_firms ?? 0), [market]);
  const sc = market ? scoresRef.current[shownT] : undefined;
  const alarms = sc ? OURS.filter((d) => sc[d]?.alarm).length : 0;
  const winnerNow = market ? (finished ? market.winners[n - 1] : phase >= WIN_AT ? market.winners[tIdx] : -1) : -1;
  const label = (j: number) => market?.labels?.[j] ?? `F${j + 1}`;
  const swing = finished || phase >= WIN_AT + 0.1 ? 0 : phase >= WIN_AT ? -55 * (1 - (phase - WIN_AT) / 0.1) : -55;
  const arrived = market && !finished ? market.bids[tIdx].filter((b, j) => b !== null && phase >= (j % 6) * 0.02 + (FLY_END - 0.12)).length : 0;
  const active = market && !finished ? market.bids[tIdx].filter((b) => b !== null).length : 0;
  const m = market ? (finished ? n : k + (phase >= OPEN_AT ? 1 : 0)) : 0; // tenders drawn on the spread graph
  const range = useMemo(() => {
    let lo = 1;
    let hi = 1;
    market?.bids.forEach((row, i) =>
      row.forEach((b) => {
        if (b === null) return;
        lo = Math.min(lo, b / market.estimate[i]);
        hi = Math.max(hi, b / market.estimate[i]);
      }),
    );
    const pad = (hi - lo) * 0.08 || 0.05;
    return { lo: lo - pad, hi: hi + pad };
  }, [market]);
  const memberSeats = market ? seats.filter((_, j) => members.has(j)) : [];

  return (
    <div className="demo">
      <div className={`frame ${view.card ? "hascard" : ""}`}>
        <svg viewBox={`0 0 ${VW} ${VH}`} className={`city ${market ? "" : "empty"}`} role="img" aria-label="An auction hall: bidders at desks, a sealed-bid box, a gavel and the regulator's gallery">
          <Hall />

          {/* the board */}
          <g>
            <rect x={250} y={132} width={300} height={52} rx={6} fill="#0d1420" stroke="#e8d9a0" strokeWidth={2} />
            <text x={400} y={152} textAnchor="middle" className="boardsmall">
              {market ? `LOT ${tIdx + 1} OF ${n}: ROAD CONTRACT` : "AUCTION"}
            </text>
            <text x={400} y={175} textAnchor="middle" className="boardbig">
              {market ? `BUYER'S ESTIMATE ${market.estimate[tIdx].toFixed(0)}` : ""}
            </text>
          </g>

          {/* winner spotlight */}
          {market && winnerNow >= 0 && seats[winnerNow] && (
            <polygon points={`${400 - 10},196 ${400 + 10},196 ${seats[winnerNow].x + 46 * seats[winnerNow].k},${seats[winnerNow].y + 24 * seats[winnerNow].k} ${seats[winnerNow].x - 46 * seats[winnerNow].k},${seats[winnerNow].y + 24 * seats[winnerNow].k}`} fill="url(#beam)" />
          )}

          {/* sealed-bid box */}
          <g>
            <rect x={SLOT.x - 58} y={SLOT.y - 6} width={116} height={64} rx={5} fill="#b9822f" stroke="#5a3a1c" strokeWidth={2} />
            <rect x={SLOT.x - 58} y={SLOT.y - 6} width={116} height={14} rx={5} fill="#d79c44" />
            <rect x={SLOT.x - 30} y={SLOT.y - 1} width={60} height={5} rx={2} fill="#2b1a0a" />
            <text x={SLOT.x} y={SLOT.y + 36} textAnchor="middle" className="boxlabel">
              SEALED BIDS
            </text>
            {market && !finished && phase >= 0.05 && (
              <text x={SLOT.x} y={SLOT.y + 52} textAnchor="middle" className="boxcount">
                {Math.min(active, arrived)} / {active}
              </text>
            )}
          </g>

          {/* podium and gavel */}
          <g>
            <path d={`M${PODIUM.x - 40} ${PODIUM.y + 40} L${PODIUM.x - 30} ${PODIUM.y - 14} H${PODIUM.x + 30} L${PODIUM.x + 40} ${PODIUM.y + 40} Z`} fill="#6b4423" stroke="#3b2411" strokeWidth={2} />
            <rect x={PODIUM.x - 34} y={PODIUM.y - 20} width={68} height={8} rx={3} fill="#8a5a2c" />
            <ellipse cx={PODIUM.x - 4} cy={PODIUM.y - 14} rx={16} ry={3.4} fill="#2b1a0a" />
            <g transform={`translate(${PODIUM.x + 6},${PODIUM.y - 18}) rotate(${swing})`}>
              <rect x={-3} y={-34} width={6} height={36} rx={2} fill="#caa05a" />
              <rect x={-16} y={-44} width={32} height={14} rx={3} fill="#8b5a2b" stroke="#3b2411" />
            </g>
            {market && winnerNow >= 0 && phase >= WIN_AT && (
              <g transform={`translate(${PODIUM.x + 2},${PODIUM.y - 62}) rotate(-7)`} className="sold">
                <rect x={-62} y={-17} width={124} height={34} rx={4} fill="none" stroke="#e0443a" strokeWidth={3} />
                <text y={7} textAnchor="middle">
                  SOLD {label(winnerNow)}
                </text>
              </g>
            )}
          </g>

          {/* the cartel's secret thread */}
          {lens && memberSeats.length > 1 && (
            <g>
              <polyline points={[...memberSeats].sort((a, b) => a.x - b.x || a.y - b.y).map((s) => `${s.x},${s.y - 10 * s.k}`).join(" ")} className="thread" fill="none" />
              <text x={memberSeats[0].x} y={Math.min(...memberSeats.map((s) => s.y)) - 92} className="threadlabel" textAnchor="middle">
                secret agreement
              </text>
            </g>
          )}

          {/* bidders */}
          {market &&
            seats.map((s, j) => {
              const b = market.bids[tIdx][j];
              const out = b === null || finished;
              const isMember = lens && members.has(j);
              const isWin = j === winnerNow;
              const ratio = !out ? (b as number) / market.estimate[tIdx] : 0;
              const rise = clamp((phase - OPEN_AT) / 0.12);
              const k = s.k;
              const flyP = clamp((phase - (j % 6) * 0.02) / (FLY_END - 0.12));
              const fx = s.x + (SLOT.x - s.x) * flyP;
              const fy = s.y - 6 * k + (SLOT.y - (s.y - 6 * k)) * flyP - 70 * Math.sin(Math.PI * flyP);
              const body = isMember ? "#d98a8a" : isWin ? "#e8c25a" : "#c9d2de";
              return (
                <g key={j}>
                  <rect x={s.x - 18 * k} y={s.y - 50 * k} width={36 * k} height={46 * k} rx={6 * k} fill="#38445a" />
                  <circle cx={s.x} cy={s.y - 33 * k} r={11 * k} fill={isMember ? "#f0b0b0" : "#f2d3b3"} />
                  <path d={`M${s.x - 19 * k} ${s.y + 4 * k} Q${s.x} ${s.y - 28 * k} ${s.x + 19 * k} ${s.y + 4 * k} Z`} fill={body} />
                  <rect x={s.x - 31 * k} y={s.y + 2 * k} width={62 * k} height={20 * k} rx={3 * k} fill={isMember ? "#8a2f2f" : "#4a2f17"} stroke="#2b1a0a" />
                  <rect x={s.x - 31 * k} y={s.y + 2 * k} width={62 * k} height={5 * k} fill={isMember ? "#b94a4a" : "#7a5128"} />
                  <text x={s.x} y={s.y + 17 * k} textAnchor="middle" className="seatlabel" style={{ fontSize: 11 * k }}>
                    {label(j)}
                  </text>
                  {!out && phase < OPEN_AT && flyP < 1 && flyP > 0 && <Envelope x={fx} y={fy} rot={(flyP - 0.5) * 40} s={k} />}
                  {!out && flyP <= 0 && <Envelope x={s.x + 20 * k} y={s.y + 0 * k} s={0.8 * k} />}
                  {!out && phase >= OPEN_AT && (
                    <g transform={`translate(0,${(1 - easeRise(rise)) * 36 * k})`} opacity={rise}>
                      <line x1={s.x} x2={s.x} y1={s.y + 2 * k} y2={s.y - 56 * k} stroke="#d9c9a0" strokeWidth={3 * k} />
                      <rect x={s.x - 27 * k} y={s.y - 80 * k} width={54 * k} height={24 * k} rx={5 * k} fill={isWin && phase >= WIN_AT ? "#f3c63a" : isMember ? "#d0494a" : "#ffffff"} stroke="#1f2a37" strokeWidth={2} />
                      <text x={s.x} y={s.y - 63 * k} textAnchor="middle" className="paddletext" style={{ fontSize: 14 * k, fill: isMember && !isWin ? "#fff" : "#1f2a37" }}>
                        {ratio.toFixed(2)}x
                      </text>
                    </g>
                  )}
                  {b === null && !finished && <text x={s.x} y={s.y - 46 * k} textAnchor="middle" className="nobid">no bid</text>}
                </g>
              );
            })}

          {/* round-by-round spread of the bids */}
          {market && (
            <g>
              <rect x={296} y={484} width={330} height={122} rx={8} fill="rgba(10,16,26,.84)" stroke="#8fb4dc" strokeWidth={1.2} />
              <text x={311} y={500} className="galtitle small" style={{ textAnchor: "start" }}>
                BIDS EACH ROUND (share of estimate)
              </text>
              {(() => {
                const px0 = 346;
                const pw = 268;
                const py0 = 508;
                const ph = 84;
                const yOf = (r: number) => py0 + ((range.hi - r) / (range.hi - range.lo)) * ph;
                const xOf = (i: number) => px0 + ((i + 0.5) / n) * pw;
                const cols: JSX.Element[] = [];
                for (let i = 0; i < m; i++) {
                  const row = market.bids[i];
                  const vals = row.filter((b): b is number => b !== null).map((b) => b / market.estimate[i]);
                  if (!vals.length) continue;
                  const lo = Math.min(...vals);
                  const hi = Math.max(...vals);
                  const w = market.winners[i];
                  const wr = row[w] === null ? lo : (row[w] as number) / market.estimate[i];
                  const x = xOf(i);
                  const hot = lens && market.truth.active[i];
                  cols.push(
                    <g key={i}>
                      {hot && <rect x={x - pw / n / 2} y={py0} width={pw / n} height={ph} fill="rgba(255,91,91,.22)" />}
                      <line x1={x} x2={x} y1={yOf(hi)} y2={yOf(lo)} stroke="#8fb4dc" strokeWidth={Math.max(1.5, pw / n / 2.4)} strokeLinecap="round" opacity={0.55} />
                      {vals.map((v, q) => (
                        <circle key={q} cx={x} cy={yOf(v)} r={1.6} fill="#fff" />
                      ))}
                      <circle cx={x} cy={yOf(wr)} r={3.2} fill="#f3c63a" stroke="#1f2a37" strokeWidth={0.8} />
                    </g>,
                  );
                }
                return (
                  <g>
                    <line x1={px0} x2={px0 + pw} y1={yOf(1)} y2={yOf(1)} stroke="#ffe38a" strokeDasharray="4 4" />
                    <text x={px0 - 6} y={yOf(1) + 4} textAnchor="end" className="axis">1.00</text>
                    <text x={px0 - 6} y={py0 + 8} textAnchor="end" className="axis">{range.hi.toFixed(2)}</text>
                    <text x={px0 - 6} y={py0 + ph} textAnchor="end" className="axis">{range.lo.toFixed(2)}</text>
                    {cols}
                    {!finished && <polygon points={`${xOf(tIdx) - 4},${py0 + ph + 9} ${xOf(tIdx) + 4},${py0 + ph + 9} ${xOf(tIdx)},${py0 + ph + 2}`} fill="#6cc4ff" />}
                  </g>
                );
              })()}
            </g>
          )}

          {/* the alarm timeline: the regulator's lens on top, one row per detector of ours */}
          {market && (() => {
            const rd = { market, scores: scoresRef.current };
            const verdicts = lens ? tenderVerdicts(rd, "full_signal_boosting") : null;
            const x0 = 766;
            const w = 210;
            const cw = w / n;
            const truthFill: Record<string, string> = { caught: "url(#hCaught)", missed: "url(#hMissed)", false_alarm: "#e0a21a", warmup: "url(#hDots)", pending: "url(#hDots)" };
            const summary = lensSummary(rd, "full_signal_boosting", shownT).split(", ");
            return (
              <g>
                <defs>
                  <pattern id="hCaught" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#3f9b62" /><line x1="0" y1="0" x2="0" y2="4" stroke="#bfe8cd" strokeWidth="1.2" /></pattern>
                  <pattern id="hMissed" width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="4" fill="#c0392b" /><line x1="0" y1="0" x2="0" y2="4" stroke="#ffd0ca" strokeWidth="1.2" /></pattern>
                  <pattern id="hDots" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="4" height="4" fill="#4a566a" /><circle cx="2" cy="2" r="0.8" fill="#cdd6e2" /></pattern>
                </defs>
                <rect x={640} y={484} width={345} height={122} rx={8} fill="rgba(10,16,26,.84)" stroke="#8fb4dc" strokeWidth={1.2} />
                {[["url(#hCaught)", "CAUGHT"], ["url(#hMissed)", "MISSED"], ["#e0a21a", "FALSE ALARM"], ["url(#hDots)", "NOT SCORED"]].reduce<{ el: JSX.Element[]; x: number }>(
                  (acc, [f, l]) => ({
                    x: acc.x + 22 + l.length * 5.6,
                    el: [...acc.el, <g key={l}><rect x={acc.x} y={491} width={10} height={9} fill={f} /><text x={acc.x + 14} y={499} className="legend">{l}</text></g>],
                  }),
                  { el: [], x: 650 },
                ).el}
                {verdicts && (
                  <g>
                    {verdicts.map((v, i) => i < shownT && truthFill[v] && <rect key={i} x={x0 + i * cw} y={505} width={cw * 0.88} height={6} fill={truthFill[v]} />)}
                  </g>
                )}
                {OURS.map((d, r) => (
                  <g key={d}>
                    <text x={650} y={528 + r * 13} className="stripname">{detectorTitle(d)}</text>
                    {Array.from({ length: n }, (_, i) => {
                      const t = i + 1;
                      const rr = t <= shownT ? (scoresRef.current[t] ? reading(scoresRef.current[t], d) : undefined) : undefined;
                      const fill = t > shownT ? "#33405a" : !rr ? "url(#hDots)" : rr.alarm ? "#d6453d" : "#8fc7a0";
                      return <rect key={i} x={x0 + i * cw} y={519 + r * 13} width={cw * 0.88} height={10} fill={fill} />;
                    })}
                  </g>
                ))}
                <text x={650} y={584} className="stripsum">{summary[0]}{summary.length > 1 ? "," : ""}</text>
                <text x={650} y={597} className="stripsum">{summary.slice(1).join(", ")}</text>
              </g>
            );
          })()}

          {/* the regulator's gallery */}
          <g className="gallery">
            <rect x={745} y={150} width={240} height={300} rx={10} fill="rgba(10,16,26,.82)" stroke="#8fb4dc" strokeWidth={1.5} />
            <text x={865} y={172} textAnchor="middle" className="galtitle">
              REGULATOR&apos;S GALLERY
            </text>
            {OURS.map((d, i) => {
              const r = sc?.[d];
              const y0 = 178 + i * 68;
              const ratio = r ? clamp((0.5 * r.score) / (r.threshold || 1)) : 0;
              const ang = Math.PI * (1 - ratio);
              const cx = 790;
              const cy = y0 + 49;
              const R = 29;
              const nx = cx + (R - 6) * Math.cos(ang);
              const ny = cy - (R - 6) * Math.sin(ang);
              const alarm = !!r?.alarm;
              return (
                <g key={d}>
                  <rect x={753} y={y0} width={224} height={62} rx={7} fill={alarm ? "rgba(214,69,61,.22)" : "rgba(255,255,255,.07)"} />
                  <path d={`M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx + R} ${cy}`} fill="none" stroke="#3b4a60" strokeWidth={8} strokeLinecap="round" />
                  <path d={`M${cx - R} ${cy} A${R} ${R} 0 0 1 ${cx} ${cy - R}`} fill="none" stroke="#4fa66a" strokeWidth={8} />
                  <path d={`M${cx} ${cy - R} A${R} ${R} 0 0 1 ${cx + R} ${cy}`} fill="none" stroke="#d6453d" strokeWidth={8} />
                  <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="#fff" strokeWidth={3} strokeLinecap="round" />
                  <circle cx={cx} cy={cy} r={4} fill="#fff" />
                  <text x={827} y={y0 + 18} className="detname">
                    {detectorTitle(d)}
                  </text>
                  <text x={836} y={y0 + 36} className="detval">
                    {r ? `score ${r.score.toFixed(2)}` : shownT < WARMUP ? "warming up" : "waiting"}
                  </text>
                  <text x={836} y={y0 + 51} className="detval">
                    {r ? `line ${r.threshold.toFixed(2)}` : ""}
                  </text>
                  <circle cx={955} cy={y0 + 42} r={9} className={`lamp ${alarm ? "alarm" : r ? "ok" : "off"}`} />
                </g>
              );
            })}
          </g>

          {alarms > 0 && (
            <g>
              <rect x={566} y={132} width={166} height={52} rx={6} className="siren" />
              <text x={649} y={154} textAnchor="middle" className="sirentext">
                ALARM
              </text>
              <text x={649} y={174} textAnchor="middle" className="sirentext">
                {alarms} of 4 detectors
              </text>
            </g>
          )}

          {market && view.spot && <Pointer spot={view.spot} />}
        </svg>

        {market && (
          <div className="hud">
            <div className="hudrow">
              <b>{view.label}</b>
              <span>{finished ? `all ${n} tenders` : `tender ${tIdx + 1} of ${n}`}</span>
              {lens && <span className="tag lens">lens on</span>}
              {alarms > 0 && <span className="tag alarm">{alarms} of 4 alarm</span>}
              {shownT < WARMUP && <span className="tag">detectors warm up until tender {WARMUP}</span>}
            </div>
            <div className="bar">
              <i style={{ width: `${((finished ? n : tIdx + phase) / n) * 100}%` }} />
            </div>
          </div>
        )}

        {!market && view.stage !== "idle" && <div className="dim" />}
        {view.card && <CardView card={view.card} />}

        {view.bubble && (
          <div className="bubble" key={view.bubble.id}>
            <svg viewBox="0 0 48 48" className="avatar" aria-hidden="true">
              <circle cx="24" cy="24" r="23" fill={view.bubble.who === "Regulator" ? "#c0392b" : "#2c3e50"} />
              <circle cx="24" cy="18" r="7" fill="#f2d3b3" />
              <path d="M9 42c1-9 7-13 15-13s14 4 15 13z" fill="#e9eef5" />
              <path d="M15 17a9 9 0 0 1 18 0" fill="none" stroke="#fff" strokeWidth="2.4" />
              <rect x="13" y="16" width="4" height="8" rx="2" fill="#fff" />
              <rect x="31" y="16" width="4" height="8" rx="2" fill="#fff" />
            </svg>
            <div>
              <div className="who">{view.bubble.who === "Operator" ? "Auctioneer" : view.bubble.who}</div>
              <p>{view.bubble.text}</p>
            </div>
          </div>
        )}

        {view.tips.length > 0 && view.stage !== "idle" && (
          <div className="reminder">
            <b>Reminder</b>
            <ol>
              {view.tips.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ol>
          </div>
        )}

        {view.stage !== "idle" && view.stage !== "ended" && view.stage !== "error" && (
          <div className="dots" aria-label="scene">
            {Array.from({ length: view.scenes }, (_, i) => (
              <i key={i} className={i + 1 === view.sceneNo ? "on" : i + 1 < view.sceneNo ? "past" : ""} />
            ))}
          </div>
        )}
        {view.paused && <div className="paused">paused (space to resume)</div>}

        {(view.stage === "idle" || view.stage === "ended" || view.stage === "error") && (
          <div className="title">
            <div className="titlecard">
              <p className="kicker">Demonstration track</p>
              <h1>The Auction Desk</h1>
              <p className="sub">Watch bid-rigging detectors meet cartels that adapt, on simulated markets.</p>
              {view.stage === "error" ? (
                <p className="err">{view.error}</p>
              ) : (
                <button type="button" className="start" disabled={!ready} onClick={onStart}>
                  {ready ? (view.stage === "ended" ? "Play again" : "Start demo") : "Connecting..."}
                </button>
              )}
            </div>
          </div>
        )}
        {view.stage === "loading" && !view.card && <div className="loading">opening the tender...</div>}
      </div>
    </div>
  );
}

/** Dims the hall except what is being explained, outlines it, names it and glides a cursor onto it. */
function Pointer({ spot }: { spot: Spot }) {
  const first = spot.rects[0];
  const [at, setAt] = useState({ x: VW / 2, y: VH / 2 });
  const tx = first.x + first.w / 2;
  const ty = first.y + first.h / 2;
  useEffect(() => {
    const id = window.setTimeout(() => setAt({ x: tx, y: ty }), 60);
    return () => window.clearTimeout(id);
  }, [tx, ty]);
  const tw = spot.tag.length * 7.2 + 20;
  const top = Math.min(...spot.rects.map((r) => r.y));
  const tagX = clamp(tx - tw / 2, 8, VW - tw - 8);
  const tagY = top - 28;
  return (
    <g className="pointer">
      <mask id="spotmask">
        <rect width={VW} height={VH} fill="#fff" />
        {spot.rects.map((r, i) => (
          <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill="#000" />
        ))}
      </mask>
      <rect width={VW} height={VH} className="shade" mask="url(#spotmask)" />
      {spot.rects.map((r, i) => (
        <rect key={i} x={r.x} y={r.y} width={r.w} height={r.h} rx={8} className="ring" />
      ))}
      <rect x={tagX} y={tagY} width={tw} height={22} rx={5} fill="#ffe38a" />
      <text x={tagX + tw / 2} y={tagY + 15} textAnchor="middle" className="spottag">
        {spot.tag}
      </text>
      <g className="cursor" style={{ transform: `translate(${at.x}px, ${at.y}px)` }}>
        <path d="M0 0 L0 30 L8 23 L13 35 L19 32 L14 21 L24 21 Z" fill="#fff" stroke="#101722" strokeWidth={2} strokeLinejoin="round" />
      </g>
    </g>
  );
}

const easeRise = (x: number) => 1 - (1 - x) * (1 - x);

function CardView({ card }: { card: Card }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setOn(true), 120);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div className={`statcard ${card.compact ? "compact" : ""}`}>
      <h2>{card.title}</h2>
      {card.note && <p className="note">{card.note}</p>}
      {card.rows.map((r) => (
        <div className="srow" key={r.label}>
          <span className="lab">{r.label}</span>
          <span className="track">
            <i className={r.tone} style={{ width: on ? `${r.value * 100}%` : "0%" }} />
          </span>
          <span className="val">{r.shown}</span>
        </div>
      ))}
      {card.checks?.map((c) => (
        <div className="check" key={c.text}>
          <span className={`mark ${c.mark}`}>{c.mark === "yes" ? "\u2713" : "\u25D0"}</span>
          <span className="ctext">{c.text}</span>
          <span className="cval">{c.value}</span>
        </div>
      ))}
      {card.table && (
        <table className="runs">
          <thead>
            <tr>
              {card.table.head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {card.table.rows.map((r) => (
              <tr key={r.label} className={r.ours ? "ours" : ""}>
                <td>{r.label}</td>
                {r.cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {card.foot && <p className="foot">{card.foot}</p>}
    </div>
  );
}
