import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import AllDetectors, { detectorRows } from "./AllDetectors";
import { FACTS } from "./DetectorsPanel";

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
const ORIGINAL = ["Full-Signal Boosting", "Single-Null Boosting", "Logistic Dependence", "Bandit-Selected Boosting", "ml_screens", "mixture_cluster", "isolation_forest", "variance_screen", "relative_distance", "benford", "randomisation_groups", "cobidding_network", "bayesian_sequential"];
const labels = (rows: { label: string }[]) => rows.map((r) => r.label);

describe("detectorRows", () => {
  it("lists the 13 detectors and the CV screen, best simulated AUC first, those without one last in their own order", () => {
    expect(labels(detectorRows(SIM, REAL, "sim"))).toEqual([
      "Logistic Dependence", "Bandit-Selected Boosting", "Full-Signal Boosting", "Single-Null Boosting", "ml_screens", "relative_distance", "variance_screen", "isolation_forest", "mixture_cluster", "benford",
      "randomisation_groups", "cobidding_network", "bayesian_sequential", "CV screen",
    ]);
  });
  it("sorts by a country's real AUC, best first, leaving detectors that were not run in their original order", () => {
    expect(labels(detectorRows(SIM, REAL, "italy")).slice(0, 3)).toEqual(["CV screen", "variance_screen", "Logistic Dependence"]); // 0.630, 0.620, 0.618
    expect(labels(detectorRows(SIM, REAL, "italy")).slice(3)).toEqual(ORIGINAL.filter((l) => !["variance_screen", "Logistic Dependence"].includes(l)));
    expect(labels(detectorRows(SIM, REAL, "japan")).slice(0, 2)).toEqual(["CV screen", "Full-Signal Boosting"]); // 0.739, 0.539
  });
  it("keeps the original order, with the CV screen last, when no detector has a value to sort by", () => {
    expect(labels(detectorRows(SIM, REAL, "brazil"))).toEqual([...ORIGINAL, "CV screen"]);
    expect(labels(detectorRows(null, undefined, "sim"))).toEqual([...ORIGINAL, "CV screen"]);
  });
  it("says whose each detector is and whether it learns", () => {
    const rows = detectorRows(SIM, REAL, "sim");
    const by = (l: string) => rows.find((r) => r.label === l)!;
    expect([by("Full-Signal Boosting").who, by("Full-Signal Boosting").learns]).toEqual(["ours", true]);
    expect([by("benford").who, by("benford").learns]).toEqual(["credited", false]);
    expect([by("CV screen").who, by("CV screen").learns]).toEqual(["published, credited", false]);
  });
});

describe("AllDetectors", () => {
  const rowOf = (label: string) => screen.getByRole("rowheader", { name: label }).closest("tr") as HTMLElement;
  const cells = (label: string) => within(rowOf(label)).getAllByRole("cell").map((c) => c.textContent);

  it("is a table of every detector with whose it is, whether it learns, how it works and the logged AUCs", () => {
    render(<AllDetectors sim={SIM} real={REAL} />);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Detector", "Whose", "Learns", "How it works", "Simulated", "Italy", "Brazil", "Japan"]);
    expect(screen.getAllByRole("rowheader")).toHaveLength(14);
    const stat = FACTS.find((f) => f.name === "logistic_dependence")!;
    expect(cells("Logistic Dependence")).toEqual(["ours", "learns", stat.short, "0.864", "0.618", "-", "-"]);
    expect(cells("benford")).toEqual(["credited", "fixed", FACTS.find((f) => f.name === "pub:benford")!.short, "0.582", "-", "-", "-"]);
  });

  it("gives the CV screen real AUCs only, labelled published and credited", () => {
    render(<AllDetectors sim={SIM} real={REAL} />);
    const c = cells("CV screen");
    expect([c[0], c[1], c[3], c[4], c[5], c[6]]).toEqual(["published, credited", "fixed", "-", "0.630", "-", "0.739"]);
  });

  it("re-sorts by the chosen column and says which is chosen", () => {
    render(<AllDetectors sim={SIM} real={REAL} />);
    const order = () => screen.getAllByRole("rowheader").map((h) => h.textContent);
    expect(order()[0]).toBe("Logistic Dependence");
    expect(screen.getByRole("button", { name: "Simulated" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Italy" }));
    expect(order().slice(0, 3)).toEqual(["CV screen", "variance_screen", "Logistic Dependence"]);
    expect(screen.getByRole("button", { name: "Italy" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Simulated" })).toHaveAttribute("aria-pressed", "false");
  });

  it("draws a bar per detector with a simulated AUC, from AUC 0.40 at the left, and a chance line at 0.5", () => {
    const { container } = render(<AllDetectors sim={SIM} real={REAL} />);
    const bars = [...container.querySelectorAll("rect.auc-bar")];
    expect(bars).toHaveLength(10);
    expect(bars[0].getAttribute("data-detector")).toBe("Logistic Dependence");
    // 200 units wide for AUC 0.40 to 1.00: 0.864 is (0.864 - 0.4) / 0.6 of it
    expect(Number(bars[0].getAttribute("width"))).toBeCloseTo(((0.864 - 0.4) / 0.6) * 200, 6);
    const chance = container.querySelector("line.chance")!;
    expect(Number(chance.getAttribute("x1")) - Number(bars[0].getAttribute("x"))).toBeCloseTo(((0.5 - 0.4) / 0.6) * 200, 6);
    expect(screen.getByText("chance 0.5")).toBeInTheDocument();
  });

  it("changes when the logged numbers change", () => {
    const { container, rerender } = render(<AllDetectors sim={{ full_signal_boosting: 0.7 }} real={undefined} />);
    expect(cells("Full-Signal Boosting")[3]).toBe("0.700");
    expect(Number(container.querySelector("rect.auc-bar")!.getAttribute("width"))).toBeCloseTo(100, 6);
    rerender(<AllDetectors sim={{ full_signal_boosting: 0.4 }} real={undefined} />);
    expect(cells("Full-Signal Boosting")[3]).toBe("0.400");
    expect(Number(container.querySelector("rect.auc-bar")!.getAttribute("width"))).toBeCloseTo(0, 6);
  });

  it("keeps the bar chart in order of simulated AUC when the table is sorted by a country", () => {
    const { container } = render(<AllDetectors sim={SIM} real={REAL} />);
    fireEvent.click(screen.getByRole("button", { name: "Japan" }));
    expect(container.querySelector("rect.auc-bar")!.getAttribute("data-detector")).toBe("Logistic Dependence");
  });

  it("states what the real numbers show, for the countries that have both the CV screen and one of ours, and what a dash means", () => {
    render(<AllDetectors sim={SIM} real={REAL} />);
    expect(screen.getByText("Italy: the fixed CV screen scores 0.630, our best learning detector logistic_dependence 0.618.")).toBeInTheDocument();
    expect(screen.getByText("Japan: the fixed CV screen scores 0.739, our best learning detector full_signal_boosting 0.539.")).toBeInTheDocument();
    expect(screen.queryByText(/^Brazil:/)).not.toBeInTheDocument();
    expect(screen.getByText(/A dash means no logged value/)).toBeInTheDocument();
  });

  it("shows dashes and says the simulated numbers are missing when nothing was logged", () => {
    const { container } = render(<AllDetectors sim={null} real={undefined} />);
    expect(container.querySelectorAll("rect.auc-bar")).toHaveLength(0);
    expect(screen.getByText("No logged simulated AUC is available.")).toBeInTheDocument();
    expect(cells("Full-Signal Boosting")).toEqual(["ours", "learns", FACTS[0].short, "-", "-", "-", "-"]);
  });
});
