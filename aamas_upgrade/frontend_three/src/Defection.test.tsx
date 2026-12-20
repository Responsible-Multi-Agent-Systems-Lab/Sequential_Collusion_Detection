import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import Defection, { defectionRows } from "./Defection";
import { makeDefection } from "./test/fixtures";

describe("defectionRows", () => {
  it("groups the learning runs by cartel size and enforcement and gives the mean and range", () => {
    const rows = defectionRows(makeDefection());
    expect(rows.map((r) => [r.size, r.punish, r.n_runs])).toEqual([
      [4, 0, 2],
      [4, 3, 2],
      [12, 0, 2],
      [12, 3, 2],
    ]);
    expect(rows[0].defection.mean).toBeCloseTo(0.85);
    expect([rows[0].defection.min, rows[0].defection.max]).toEqual([0.8, 0.9]);
    expect(rows[1].war.mean).toBeCloseTo(0.55);
    expect(rows[0].timeline).toBe("DPPC-");
  });
});

describe("Defection", () => {
  it("explains the game without imposing a cartel and states that the rules are assumptions", () => {
    render(<Defection result={makeDefection()} />);
    expect(screen.getByText(/Here no cartel is imposed/)).toBeInTheDocument();
    expect(screen.getByText(/2 independent learning runs per row, each trained on 500 markets/)).toBeInTheDocument();
    expect(screen.getByText(/payoffs and the enforcement rule are our assumptions/)).toBeInTheDocument();
  });

  it("has one table per cartel size with the baselines first and a row per enforcement length", () => {
    render(<Defection result={makeDefection()} />);
    expect(screen.getByRole("heading", { name: "4 of 12 firms in the cartel, the rest competing" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Every firm is in the cartel (12 of 12)" })).toBeInTheDocument();
    const tables = screen.getAllByRole("table");
    expect(tables).toHaveLength(2);
    const rows = within(tables[0]).getAllByRole("row");
    expect(rows).toHaveLength(5); // header, no cartel, imposed, two learning rows
    expect(within(rows[1]).getAllByRole("cell").map((c) => c.textContent)).toEqual(["no cartel", "n/a", "n/a", "98.5%", "0.0080", "10%"]);
    expect(within(rows[2]).getAllByRole("cell")[0].textContent).toBe("imposed (nobody defects)");
    expect(within(rows[3]).getAllByRole("cell").map((c) => c.textContent)).toEqual([
      "learning, none",
      "85% (80% to 90%)",
      "0% (0% to 0%)",
      "99.0% (99.0% to 99.0%)",
      "0.0080 (0.0080 to 0.0080)",
      "20% (20% to 20%)",
    ]);
    expect(within(rows[4]).getAllByRole("cell")[0].textContent).toBe("learning, 3-tender war");
  });

  it("draws a strip per row, one cell per tender, and explains the colours", () => {
    render(<Defection result={makeDefection()} />);
    const strips = screen.getAllByRole("img", { name: /Tender by tender: DPPC-/ });
    expect(strips).toHaveLength(4);
    expect(strips[0].querySelectorAll("i")).toHaveLength(5);
    expect(strips[0].querySelectorAll("i")[1]).toHaveAttribute("title", "tender 2: price war");
    expect(screen.getByText(/green is a tender where everyone complied, red a tender with a defection/)).toBeInTheDocument();
  });
});
