/**
 * MEH-3739: the עוסק פטור ceiling lives twice, once for the admin billing
 * screen (backend/app/pricing.py) and once for the pricing calculator's
 * helper line (frontend/lib/pricing-calculator.js). It changes every January,
 * so a January edit that updates one and forgets the other must go red here.
 * Reads the backend file as text because no frontend code runs it (a config
 * shape, testing.md «A test runs the code»).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { EXEMPT_DEALER_CEILING_ILS, EXEMPT_DEALER_CEILING_YEAR } from "@/lib/pricing-calculator";

const PRICING_PY = path.resolve(__dirname, "../../backend/app/pricing.py");

/** The newest `year: agorot` row of the backend table. @param {string} src */
function newestRow(src) {
  // Comments out first: a commented-out row is not a row.
  const code = src
    .split("\n")
    .map((line) => line.split("#")[0])
    .join("\n");
  const table = code.match(/^EXEMPT_DEALER_CEILINGS_AGOROT: [^=]+= \{([^}]*)\}/m);
  expect(table, "EXEMPT_DEALER_CEILINGS_AGOROT not found in backend/app/pricing.py").not.toBeNull();
  const rows = [.../** @type {RegExpMatchArray} */ (table)[1].matchAll(/(\d{4}): ([\d_]+)/g)].map((m) => ({
    year: Number(m[1]),
    agorot: Number(m[2].replaceAll("_", "")),
  }));
  expect(rows.length).toBeGreaterThan(0);
  return rows.reduce((a, b) => (b.year > a.year ? b : a));
}

describe("exempt-dealer ceiling: frontend and backend agree", () => {
  const newest = newestRow(fs.readFileSync(PRICING_PY, "utf8"));

  it("same amount", () => {
    expect(EXEMPT_DEALER_CEILING_ILS * 100).toBe(newest.agorot);
  });

  it("same year", () => {
    expect(EXEMPT_DEALER_CEILING_YEAR).toBe(newest.year);
  });
});
