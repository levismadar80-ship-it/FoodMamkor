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

/** @param {string} src @param {string} name */
function pyInt(src, name) {
  const m = src.match(new RegExp(`^${name}: Final = ([0-9_]+)$`, "m"));
  expect(m, `${name} not found in backend/app/pricing.py`).not.toBeNull();
  return Number(/** @type {RegExpMatchArray} */ (m)[1].replaceAll("_", ""));
}

describe("exempt-dealer ceiling: frontend and backend agree", () => {
  const src = fs.readFileSync(PRICING_PY, "utf8");

  it("same amount", () => {
    expect(EXEMPT_DEALER_CEILING_ILS * 100).toBe(pyInt(src, "EXEMPT_DEALER_CEILING_AGOROT"));
  });

  it("same year", () => {
    expect(EXEMPT_DEALER_CEILING_YEAR).toBe(pyInt(src, "EXEMPT_DEALER_CEILING_YEAR"));
  });
});
