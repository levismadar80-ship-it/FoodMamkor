/**
 * MEH-4167 — the top navigation bar stays invisible for its first 500 ms
 * (Turbo's default progressBarDelay). At 150 ms the bar was often painted when
 * iPhone Safari took the snapshot it shows during a swipe Back, so the old
 * page came back with a stale bar across its top.
 *
 * Source text on purpose: jsdom runs no CSS animations, so nothing here can
 * render the delay (testing.md, MEH-3531).
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8");

// The default rule, and the one inside the reduced-motion media query.
const rules = [...css.matchAll(/\.nav-progress\s*\{([^}]*)\}/g)].map((m) => m[1]);
const reduced = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{\s*\.nav-progress\s*\{([^}]*)\}/.exec(css)?.[1];

const delayMs = (body) => {
  const anim = /animation\s*:\s*([^;]+);/.exec(body);
  if (!anim) return null;
  // The second time value in the shorthand is the delay.
  const times = [...anim[1].matchAll(/(\d+(?:\.\d+)?)(ms|s)\b/g)].map(([, n, u]) =>
    u === "s" ? Number(n) * 1000 : Number(n),
  );
  return times.length >= 2 ? times[1] : 0;
};

describe("nav-progress show delay", () => {
  it("has a default and a reduced-motion rule", () => {
    expect(rules).toHaveLength(2);
    expect(reduced).toBe(rules[1]);
  });

  it("waits at least 500 ms before the bar grows", () => {
    expect(delayMs(rules[0])).toBeGreaterThanOrEqual(500);
  });

  it("waits at least 500 ms before the reduced-motion bar shows", () => {
    expect(delayMs(rules[1])).toBeGreaterThanOrEqual(500);
  });

  it("keeps both bars on screen once shown (fill-mode forwards)", () => {
    expect(rules[0]).toMatch(/animation\s*:[^;]*\bforwards\b/);
    expect(reduced).toMatch(/animation\s*:[^;]*\bforwards\b/);
  });

  it("starts at zero width, so nothing paints during the delay", () => {
    expect(rules[0]).toMatch(/width\s*:\s*0\b/);
    expect(rules[1]).not.toMatch(/width\s*:/);
  });
});
