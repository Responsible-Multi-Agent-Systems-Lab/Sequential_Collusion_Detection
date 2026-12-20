import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import DetectorsPanel, { FACTS, realSentence, simSentence } from "./DetectorsPanel";

const BACKEND = ["full_signal_boosting", "single_null_boosting", "logistic_dependence", "bandit_selected_boosting", "pub:variance_screen", "pub:relative_distance", "pub:benford", "pub:randomisation_groups", "pub:cobidding_network", "pub:bayesian_sequential", "pub:ml_screens", "pub:mixture_cluster", "pub:isolation_forest"]; // the names /api/meta serves
const SIM = {
  full_signal_boosting: 0.862,
  single_null_boosting: 0.848,
  logistic_dependence: 0.864,
  bandit_selected_boosting: 0.863,
  "pub:ml_screens": 0.806,
  "pub:relative_distance": 0.676,
  "pub:variance_screen": 0.651,
  "pub:isolation_forest": 0.622,
  "pub:mixture_cluster": 0.592,
  "pub:benford": 0.582,
};
const REAL = { "CV screen (credited)|italy": 0.63, "logistic_dependence|italy": 0.618, "pub:variance_screen|italy": 0.62, "CV screen (credited)|japan": 0.739, "full_signal_boosting|japan": 0.539 };

describe("FACTS", () => {
  it("covers every detector the backend serves exactly once, with the learning ones marked", () => {
    expect(FACTS.map((f) => f.name).sort()).toEqual([...BACKEND].sort());
    expect(new Set(FACTS.map((f) => f.name)).size).toBe(FACTS.length);
    expect(FACTS.filter((f) => f.learns).map((f) => f.label)).toEqual(["Full-Signal Boosting", "Single-Null Boosting", "Logistic Dependence", "Bandit-Selected Boosting", "ml_screens", "mixture_cluster", "isolation_forest"]);
    expect(FACTS.filter((f) => !f.learns)).toHaveLength(6);
    expect(FACTS.filter((f) => f.ours).every((f) => f.learns)).toBe(true);
  });
  it("gives every detector a one-line description that fits a table cell", () => {
    for (const f of FACTS) {
      expect(f.short.length).toBeGreaterThan(10);
      expect(f.short.length).toBeLessThanOrEqual(56);
      expect(f.short.endsWith(".")).toBe(false);
    }
  });
});

describe("simSentence and realSentence", () => {
  it("names the best learning detector and the best fixed screen on simulated markets", () => {
    expect(simSentence(SIM)).toBe("On simulated markets the best learning detector is Logistic Dependence (AUC 0.864) and the best fixed screen is relative_distance (AUC 0.676).");
  });
  it("compares the CV screen with our best learning detector per country, and is empty without both", () => {
    expect(realSentence(REAL, "italy")).toBe("Italy: the fixed CV screen scores 0.630, our best learning detector logistic_dependence 0.618.");
    expect(realSentence(REAL, "japan")).toBe("Japan: the fixed CV screen scores 0.739, our best learning detector full_signal_boosting 0.539.");
    expect(realSentence(REAL, "brazil")).toBe("");
  });
});

describe("DetectorsPanel", () => {
  const items = (name: string) => within(screen.getByRole("list", { name })).getAllByRole("listitem");

  it("shows only the learning detectors, with what each is, and the logged AUCs", () => {
    render(<DetectorsPanel kind="learning" sim={SIM} real={REAL} />);
    expect(screen.getByText(/These detectors are fitted to data/)).toBeInTheDocument();
    const cards = items("Learning detectors");
    expect(cards).toHaveLength(7);
    const stat = cards[2];
    expect(within(stat).getByText("Logistic Dependence")).toBeInTheDocument();
    expect(within(stat).getByText("ours")).toBeInTheDocument();
    expect(within(stat).getByText(/logistic regression/)).toBeInTheDocument();
    expect(within(stat).getByText("simulated 0.864")).toBeInTheDocument();
    expect(within(stat).getByText("italy 0.618")).toBeInTheDocument();
    expect(within(stat).getByText("brazil -")).toBeInTheDocument();
    expect(screen.queryByText("variance_screen")).not.toBeInTheDocument();
    expect(screen.queryByText("CV screen")).not.toBeInTheDocument();
  });

  it("shows the fixed screens and the published CV screen, and says they cannot be retrained", () => {
    render(<DetectorsPanel kind="fixed" sim={SIM} real={REAL} />);
    expect(screen.getByText(/They cannot be retrained/)).toBeInTheDocument();
    const cards = items("Non-learning detectors");
    expect(cards).toHaveLength(7); // 6 fixed + the CV screen
    const cv = cards[6];
    expect(within(cv).getByText("CV screen")).toBeInTheDocument();
    expect(within(cv).getByText("published (credited)")).toBeInTheDocument();
    expect(within(cv).getByText(/coefficient of variation/)).toBeInTheDocument();
    expect(within(cv).getByText("italy 0.630")).toBeInTheDocument();
    expect(within(cv).getByText("japan 0.739")).toBeInTheDocument();
    expect(screen.queryByText("bandit_selected_boosting")).not.toBeInTheDocument();
  });

  it("shows dashes when no logged numbers are available, and explains what a dash means", () => {
    render(<DetectorsPanel kind="learning" sim={null} real={undefined} />);
    expect(within(items("Learning detectors")[0]).getByText("simulated -")).toBeInTheDocument();
    expect(screen.getByText(/a dash means that detector was not run on the real tenders/)).toBeInTheDocument();
  });
});
