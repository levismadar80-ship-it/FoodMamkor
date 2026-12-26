// @ts-check
/**
 * Module:   order-basics
 * Purpose:  The two order helpers every business list needs through the saved
 *           cart (lib/order-cart.js, lib/daily-stock.js), without the owner's
 *           order schemas and the price calculator that lib/product-orders.js
 *           brings: about 4 KB less before a page is ready.
 * Does NOT: import lib/product-orders.js, which gives these two on.
 * Related:  e2e/flows/60-first-load-js-budget.spec.ts (the budget).
 */
import { dateTimeFormat } from "@/lib/intl-cache";
import { MARKET_TIME_ZONE } from "@/lib/site-region";

/** "YYYY-MM-DD" of an instant on the Israel clock. */
export function israelDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateTimeFormat("en-CA", { timeZone: MARKET_TIME_ZONE }).format(d);
}

/** Price units whose amount is known only once the order is weighed (backend WEIGHED_PRICE_UNITS). */
const WEIGHED_UNITS = new Set(["kg", "100g"]);

/** @param {string | null | undefined} unit */
export function isWeighedUnit(unit) {
  return WEIGHED_UNITS.has(unit ?? "");
}
