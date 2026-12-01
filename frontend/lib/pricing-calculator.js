// @ts-check
/**
 * Module:   pricing-calculator
 * Purpose:  The math behind the pricing calculator in the «איך לתמחר מוצר»
 *           guide (MEH-4124): costs in, suggested price per unit out. Same
 *           four parts the guide teaches — ingredients, packaging, the
 *           owner's time, and one percentage for fixed costs and profit
 *           (cost-plus markup, as in the guide's jam-jar example: 28₪ cost
 *           + 25% = 35₪).
 * Touches:  nothing — a pure function.
 * Does NOT: format shekels (lib/utils.js:formatPrice) or render anything
 *           (components/PricingCalculator.jsx).
 */

const PERCENT = 100;
const MINUTES_PER_HOUR = 60;
const MAX_INPUT = 1e9; // a typo like 1e308 would print «∞₪»

/**
 * A typed amount as a number, or NaN when it is not one. Accepts «2,5» and
 * «2.5» (one decimal mark) and «1,234» / «1,234.5» (comma thousands). Spaces
 * are ignored.
 * @param {unknown} raw
 */
export function parseCostInput(raw) {
  const s = String(raw ?? "").replace(/\s/g, "");
  if (s === "") return 0;
  // Split on commas instead of one big regex: a nested-quantifier regex here
  // is a backtracking risk (eslint security/detect-unsafe-regex).
  const parts = s.split(",");
  let norm = s;
  if (parts.length > 1 && isThousands(parts)) norm = parts.join("");
  else if (parts.length === 2 && !s.includes(".")) norm = parts.join(".");
  else if (parts.length > 1) return NaN;
  const dots = norm.split(".").length - 1;
  if (dots > 1 || !/^[\d.]+$/.test(norm) || !/\d/.test(norm)) return NaN;
  return Number(norm);
}

const GROUP = 3;

/** «1,234» / «12,345.6»: 1–3 digits, then groups of exactly three.
 * @param {string[]} parts */
function isThousands(parts) {
  const [head, ...rest] = parts;
  const last = rest[rest.length - 1].split(".")[0];
  const groups = [...rest.slice(0, -1), last];
  return /^\d+$/.test(head) && head.length <= GROUP && groups.every((g) => g.length === GROUP && /^\d+$/.test(g));
}

/** @param {unknown} v */
function costValue(v) {
  const n = parseCostInput(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_INPUT) : 0;
}

/** @param {number} n */
const round2 = (n) => Math.round(n * PERCENT) / PERCENT;

/**
 * Ingredients and work minutes are per batch (one tray, one pot); packaging
 * is per unit. Empty or negative inputs count as 0. Returns null while the
 * batch yield is missing, because a per-unit price needs it.
 *
 * @param {{ ingredients?: unknown, units?: unknown, packaging?: unknown,
 *           minutes?: unknown, hourlyRate?: unknown, markupPct?: unknown }} input
 * @returns {null | { costPerUnit: number, extraPerUnit: number, price: number }}
 */
export function computeUnitPrice(input) {
  const units = costValue(input.units);
  if (units === 0) return null;
  const batchCost = costValue(input.ingredients) + (costValue(input.minutes) / MINUTES_PER_HOUR) * costValue(input.hourlyRate);
  const costPerUnit = batchCost / units + costValue(input.packaging);
  const price = round2(costPerUnit * (1 + costValue(input.markupPct) / PERCENT));
  const cost = round2(costPerUnit);
  return {
    costPerUnit: cost,
    // From the rounded figures, so cost + extra is exactly the price shown.
    extraPerUnit: round2(price - cost),
    price,
  };
}

/** The guide's jam-jar example, used as the calculator's starting values. */
export const PRICING_EXAMPLE = Object.freeze({
  ingredients: "9",
  units: "1",
  packaging: "4",
  minutes: "15",
  hourlyRate: "60",
  markupPct: "25",
});
