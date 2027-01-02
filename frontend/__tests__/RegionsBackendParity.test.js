import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

import { REGIONS } from "@/data/regions";

/**
 * MEH-4095 — the backend's copy of REGIONS (backend/app/data/regions.py,
 * read by the search to answer «נגב», «הצפון», «השרון») equals what
 * frontend/data/regions.js shows; the towns are generated from the backend's
 * (MEH-4467). Same shape as
 * IsraelCitiesParity.test.js (MEH-3337): read the PYTHON source and compare.
 *
 * DISCRIMINATION — each case fails against a plausible wrong change:
 *   - add a city to one side only      → "same cities, same order"
 *   - add or rename a region key       → "same region keys"
 *   - break the Python parse           → the control in backendRegions()
 */

const PY = path.resolve(__dirname, "..", "..", "backend", "app", "data", "regions.py");

/** { key: [cities] } parsed out of the Python REGIONS dict. */
function backendRegions() {
  const src = readFileSync(PY, "utf8");
  const block = src.match(/\nREGIONS: [^\n]*\{\n([\s\S]*?)\n\}\n/);
  expect(block, "REGIONS not found in regions.py — the parse broke").toBeTruthy();
  /** @type {Record<string, string[]>} */
  const out = {};
  let key = null;
  for (const line of block[1].split("\n")) {
    const code = line.replace(/#.*$/, "");
    const head = code.match(/^\s{4}"([a-z_]+)": \($/);
    if (head) {
      key = head[1];
      out[key] = [];
      continue;
    }
    for (const m of code.matchAll(/"([^"]+)"|'([^']+)'/g)) out[key].push(m[1] ?? m[2]);
  }
  // CONTROL: an empty parse would make every comparison below pass.
  expect(Object.keys(out).length, "parsed almost no regions").toBeGreaterThan(5);
  return out;
}

describe("REGIONS parity with the backend", () => {
  it("same region keys, same order", () => {
    expect(Object.keys(backendRegions())).toEqual(REGIONS.map((r) => r.key));
  });

  it("every region has a name of its own", () => {
    const names = REGIONS.map((r) => r.name);
    expect(names.every((name) => typeof name === "string" && name.trim())).toBe(true);
    expect(new Set(names).size).toBe(names.length);
  });

  it("same cities, same order, in every region", () => {
    const back = backendRegions();
    for (const r of REGIONS) {
      expect(back[r.key], `region ${r.key}`).toEqual(r.cities);
    }
  });
});
