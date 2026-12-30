// @ts-check
/**
 * Module:   pricing-calculator
 * Purpose:  The math behind the pricing calculator in the «איך לתמחר מוצר»
 *           guide (MEH-4124): costs in, suggested price per unit out.
 *           v2 (6/12): waste, fixed costs and profit as two percentages,
 *           a payment fee, VAT for עוסק מורשה, and an event order (a quantity
 *           plus one delivery charge) — the parts the free calculators of
 *           Craftybase, Big Cartel and Toast's bakery guide add on top of
 *           cost-plus.
 * Touches:  nothing — a pure function.
 * Does NOT: format shekels (lib/utils.js:formatPrice) or render anything
 *           (components/PricingCalculator.jsx).
 *
 * Since 10/12 a product can be sold as a pack («מארז של 6 מאפינס»): `packSize`
 * units go in one pack, packaging is per pack, and every price below is per
 * pack (the sold item). packSize 1 = the old per-unit calculator.
 *
 * The order, per sold item (a unit, or a pack of `packSize` units):
 *   cost      = (ingredients + labour) / (units × (1 − waste)) × packSize + packaging
 *   before    = cost × (1 + overhead% + profit%)      ← the guide's «28 + 25%»
 *               + delivery / quantity (event order only; a pass-through,
 *               so it is not marked up)
 *   price     = before × (1 + VAT if עוסק מורשה) / (1 − fee%)
 *               ← card and app fees are charged on what the customer pays,
 *                 VAT included, so she still keeps `before` (+ the VAT she
 *                 passes on)
 */

const PERCENT = 100;
const MINUTES_PER_HOUR = 60;
const MAX_INPUT = 1e9; // a typo like 1e308 would print «∞₪»
/** Israel's VAT rate, 2026 (18% since 1/1/2025; the 2026 budget kept it). */
export const VAT_RATE = 0.18;
/**
 * The exempt-dealer (עוסק פטור) turnover ceiling, in whole shekels, and the
 * year it is for. Mirrors the newest row of EXEMPT_DEALER_CEILINGS_AGOROT in
 * backend/app/pricing.py, and PricingCeilingSync.test.js fails when the two
 * differ. Updated every January (MEH-3739): change both files together. CI
 * reminds by itself: the LEGACY date next to the backend constant fails the
 * build from 1 February when the year was not moved on (MEH-4406).
 */
export const EXEMPT_DEALER_CEILING_ILS = 122_833;
export const EXEMPT_DEALER_CEILING_YEAR = 2026;
/** Waste and the payment fee are shares of something, so they stay below 100%. */
const MAX_SHARE_PCT = 90;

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
  // «0,500» is half, not five hundred: a thousands group never starts at 0.
  if (/^0+$/.test(head)) return false;
  return /^\d+$/.test(head) && head.length <= GROUP && groups.every((g) => g.length === GROUP && /^\d+$/.test(g));
}

/** @param {unknown} v */
function costValue(v) {
  const n = parseCostInput(v);
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_INPUT) : 0;
}

/** A share of 0–90%, as a fraction. @param {unknown} v */
const share = (v) => Math.min(costValue(v), MAX_SHARE_PCT) / PERCENT;

/** @param {number} n */
const round2 = (n) => Math.round(n * PERCENT) / PERCENT;

/**
 * @typedef {{ ingredients?: unknown, units?: unknown, wastePct?: unknown,
 *   minutes?: unknown, hourlyRate?: unknown, packaging?: unknown,
 *   delivery?: unknown, quantity?: unknown, overheadPct?: unknown,
 *   profitPct?: unknown, feePct?: unknown, packSize?: unknown, vat?: boolean, event?: boolean, byWeight?: boolean }} PricingInput
 *
 * @typedef {{ materials: number, labour: number, packaging: number,
 *   overhead: number, profit: number, fee: number, vat: number }} PricingParts
 *
 * @typedef {{ price: number, costPerUnit: number, parts: PricingParts,
 *   profitSharePct: number, quantity: number, total: number | null,
 *   packSize: number, perUnit: number | null, byWeight: boolean }} PricingResult
 *   perUnit: the price of one unit inside a pack (null when packSize is 1)
 */

/**
 * Ingredients and work minutes are per batch (one tray, one pot); packaging
 * is per unit; delivery is per order and counts only in an event order.
 * Empty or negative inputs count as 0. Returns null while the batch yield is
 * missing (a per-unit price needs it), or, in an event order, while the
 * quantity is.
 *
 * `parts` add up to `price` exactly: each is rounded, and profit takes the
 * leftover agora so the breakdown on screen never disagrees with the price.
 *
 * @param {PricingInput} input
 * @returns {PricingResult | null}
 */
export function computeUnitPrice(input) {
  const units = costValue(input.units);
  if (units === 0) return null;
  // By weight an order is kilos, so 1.5 stays 1.5; units are counted whole.
  const q = costValue(input.quantity);
  const quantity = input.event ? (input.byWeight ? q : Math.floor(q)) : 1;
  if (quantity === 0) return null;
  return priceFrom(input, units, quantity);
}

/** The costs of one sold item, before any rounding. @param {PricingInput} input @param {number} units */
function costsOf(input, units) {
  // A pack of kilos is not a thing: by weight the price is per kilo.
  const pack = input.byWeight ? 1 : packSizeOf(input.packSize);
  // Per sold item: a pack holds `pack` units' worth of batch cost.
  const sellable = (units * (1 - share(input.wastePct))) / pack;
  const materials = costValue(input.ingredients) / sellable;
  const labour = ((costValue(input.minutes) / MINUTES_PER_HOUR) * costValue(input.hourlyRate)) / sellable;
  const packaging = costValue(input.packaging);
  const cost = materials + labour + packaging;
  const overhead = cost * (costValue(input.overheadPct) / PERCENT);
  return { pack, materials, labour, packaging, cost, overhead };
}

/**
 * What a price she already charges leaves her for one sold item, after the
 * costs, her wage, the VAT she passes on and the payment fee. Below 0 it does
 * not cover them. Null without a batch yield or a price.
 * @param {PricingInput} input @param {unknown} charged
 * @returns {{ left: number, pct: number } | null} pct: of the charged price
 */
export function checkPrice(input, charged) {
  const units = costValue(input.units);
  const price = costValue(charged);
  if (units === 0 || price === 0) return null;
  const { cost, overhead } = costsOf(input, units);
  const hers = (price * (1 - share(input.feePct))) / (1 + (input.vat ? VAT_RATE : 0));
  const left = round2(hers - cost - overhead);
  return { left, pct: Math.round((left / price) * PERCENT) };
}

/** @param {PricingInput} input @param {number} units @param {number} quantity @returns {PricingResult} */
function priceFrom(input, units, quantity) {
  const { pack, materials, labour, packaging, cost, overhead } = costsOf(input, units);
  const profit = cost * (costValue(input.profitPct) / PERCENT);
  const delivery = input.event ? costValue(input.delivery) / quantity : 0;
  const before = cost + overhead + profit + delivery;
  const vat = input.vat ? before * VAT_RATE : 0;
  const price = round2((before + vat) / (1 - share(input.feePct)));
  const parts = splitParts(price, { materials, labour, packaging: packaging + delivery, overhead, vat, fee: share(input.feePct) > 0 ? price - before - vat : 0 });
  return {
    price,
    costPerUnit: round2(cost + delivery),
    parts,
    // What share of the price the customer pays is profit (margin, not markup).
    profitSharePct: price > 0 ? Math.round((parts.profit / price) * PERCENT) : 0,
    quantity,
    total: input.event ? round2(price * quantity) : null,
    packSize: pack,
    perUnit: pack > 1 ? round2(price / pack) : null,
    byWeight: Boolean(input.byWeight),
  };
}

/**
 * A price that fits a price tag, rounded UP so the margin never shrinks:
 * to a whole shekel under 50, to 5 under 200, to 10 above (Shopify's market
 * rounding also rounds up to a fixed step). 53.13 → 55.
 * @param {number} price
 */
export function roundUpPrice(price) {
  const step = price < 50 ? 1 : price < 200 ? 5 : 10;
  // The epsilon keeps 55 at 55 when float math gives 55.0000000001.
  return Math.ceil(price / step - 1e-9) * step;
}

/** The largest pack: the text reader's cap too (pricing_reader COUNTS). */
const MAX_PACK = 1000;

/** Units in one pack: a whole number from 1 to 1,000; empty or 0 means sold
 * one by one. @param {unknown} v */
export function packSizeOf(v) {
  return Math.min(MAX_PACK, Math.max(1, Math.floor(costValue(v))));
}

/**
 * Rounded parts that add up to `price` exactly: profit takes the leftover
 * agora; if that would make it negative (profit 0%), materials take it.
 * @param {number} price @param {Omit<PricingParts, "profit">} raw
 * @returns {PricingParts}
 */
function splitParts(price, raw) {
  const parts = /** @type {PricingParts} */ ({ profit: 0 });
  for (const [k, v] of Object.entries(raw)) parts[/** @type {keyof PricingParts} */ (k)] = round2(v);
  const others = parts.materials + parts.labour + parts.packaging + parts.overhead + parts.fee + parts.vat;
  const left = round2(price - others);
  if (left >= 0) parts.profit = left;
  else parts.materials = round2(parts.materials + left);
  return parts;
}

/**
 * The guide's jam-jar example, used as the calculator's starting values:
 * 9 + 4 + 15 min at 60/h = 28; 10% fixed costs + 15% profit = the guide's
 * «25% להוצאות קבועות ולרווח» → 35₪. What is optional starts empty.
 */
export const PRICING_EXAMPLE = Object.freeze({
  ingredients: "9",
  units: "1",
  wastePct: "",
  minutes: "15",
  hourlyRate: "60",
  packaging: "4",
  delivery: "",
  quantity: "100",
  packSize: "",
  overheadPct: "10",
  profitPct: "15",
  feePct: "",
});
