import { describe, expect, it } from "vitest";

import css from "./styles.css?inline";

// The tokens of one theme, read from the stylesheet itself so the test cannot drift from what ships.
function tokens(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
}
const light = tokens(css.slice(css.indexOf(":root"), css.indexOf("@media (prefers-color-scheme: dark)")));
const darkStart = css.indexOf("@media (prefers-color-scheme: dark)");
const dark = { ...light, ...tokens(css.slice(darkStart, css.indexOf("* { box-sizing"))) };

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe("stylesheet: motion", () => {
  it("has no animation that loops", () => {
    expect(css).not.toMatch(/infinite/);
  });

  it("neutralises every animation and transition when the viewer asks for reduced motion", () => {
    const block = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(block).toMatch(/animation-duration: 0\.001ms !important/);
    expect(block).toMatch(/transition-duration: 0\.001ms !important/);
    expect(block).toMatch(/animation-iteration-count: 1 !important/);
    expect(block.slice(0, block.indexOf("}") + 1)).toMatch(/\*, \*::before, \*::after/);
  });
});

describe("stylesheet: tokens and scale", () => {
  const rules = css.slice(css.indexOf("* { box-sizing"));

  it("takes every colour from a token: no colour literal outside the two theme blocks", () => {
    expect(rules).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(rules).not.toMatch(/rgba?\(/);
  });

  it("uses only the type scale 11, 12, 14, 16, 20 and 28 px", () => {
    const sizes = new Set([...rules.matchAll(/font-size:\s*(\d+)px/g)].map((m) => Number(m[1])));
    expect([...sizes].sort((a, b) => a - b)).toEqual([11, 12, 14, 16, 20, 28]);
  });
});

describe.each([
  ["light", light],
  ["dark", dark],
])("stylesheet: contrast in the %s theme", (_name, t) => {
  it("keeps text readable: 4.5 to 1 for the three text roles on the paper", () => {
    expect(ratio(t.ink, t.paper)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t["ink-2"], t.paper)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t.stamp, t.paper)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(t.ours, t.paper)).toBeGreaterThanOrEqual(4.5); // the orange is also used for text
  });

  it("keeps caught, missed and false alarm apart by at least 1.5 in luminance, so no pair rests on hue alone", () => {
    expect(ratio(t.caught, t.stamp)).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.caught, t["false-alarm"])).toBeGreaterThanOrEqual(1.5);
    expect(ratio(t.stamp, t["false-alarm"])).toBeGreaterThanOrEqual(1.5);
  });
});
