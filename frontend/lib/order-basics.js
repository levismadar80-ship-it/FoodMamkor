// @ts-check
/**
 * Module:   order-basics
 * Purpose:  The order helpers every business list needs through the saved
 *           cart (lib/order-cart.js, lib/daily-stock.js), without the owner's
 *           order schemas and the price calculator that lib/product-orders.js
 *           brings: about 4 KB less before a page is ready.
 * Does NOT: import lib/product-orders.js, which gives `israelDay` and `weighedAmount` on.
 * Related:  e2e/flows/60-first-load-js-budget.spec.ts (the budget).
 */
import { israelToday } from "@/lib/israel-date";

/** "YYYY-MM-DD" of an instant on the Israel clock. */
export function israelDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return israelToday(d);
}

/** Price units whose amount is known only once the order is weighed (backend WEIGHED_PRICE_UNITS). */
const WEIGHED_UNITS = new Set(["kg", "100g"]);

/** @param {string | null | undefined} unit */
export function isWeighedUnit(unit) {
  return WEIGHED_UNITS.has(unit ?? "");
}

const GRAMS_PER_STEP = 100;
const GRAMS_PER_KG = 1000;

/**
 * MEH-3962 (persona day, 15/12): what a weighed line's count means — 3 of a
 * «ל-100 גרם» product is 300 g, 2 of a «לק״ג» product is 2 kg. null for a
 * counted unit. Same rule as item_line_text (backend product_order_outbox.py).
 * @param {string | null | undefined} unit @param {number} qty
 * @returns {{ kg: number } | { grams: number } | null}
 */
export function weighedAmount(unit, qty) {
  if (unit === "kg") return { kg: qty };
  if (unit !== "100g") return null;
  const grams = qty * GRAMS_PER_STEP;
  return grams < GRAMS_PER_KG ? { grams } : { kg: grams / GRAMS_PER_KG };
}
