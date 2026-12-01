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

/** @param {unknown} v */
function num(v) {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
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
 * @returns {null | { costPerUnit: number, extraPerUnit: number,
 *                    price: number, marginPct: number }}
 */
export function computeUnitPrice(input) {
  const units = num(input.units);
  if (units === 0) return null;
  const batchCost = num(input.ingredients) + (num(input.minutes) / MINUTES_PER_HOUR) * num(input.hourlyRate);
  const costPerUnit = batchCost / units + num(input.packaging);
  const price = costPerUnit * (1 + num(input.markupPct) / PERCENT);
  return {
    costPerUnit: round2(costPerUnit),
    extraPerUnit: round2(price - costPerUnit),
    price: round2(price),
    // Share of the price that is not cost (what Shopify's calculator calls
    // the margin); 0 when the price is 0.
    marginPct: price > 0 ? Math.round(((price - costPerUnit) / price) * PERCENT) : 0,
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
