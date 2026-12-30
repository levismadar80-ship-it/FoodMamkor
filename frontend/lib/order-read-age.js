// @ts-check
/**
 * Module:   lib/order-read-age
 * Purpose:  MEH-4467 — how old the order on the buyer's page is. The page reads
 *           it every 30 seconds (lib/use-order-live.js); when that fails it
 *           stays on screen as it was, and a sum copied from it into a message
 *           may be out of date.
 *           The age belongs to the one order object the page shows, so an
 *           answer about another order, or one the page threw away, never
 *           makes this one look fresh.
 * Does NOT: know of a payment logged since the last read: up to FRESH_MS can
 *           pass, and the business has the last word at the counter.
 * Related:  OrderStatusClient.jsx and use-order-live.js (mark what the page
 *           accepted), OrderSharePickup.jsx (asks).
 */

// Two of the page's own reads.
const FRESH_MS = 60_000;

/** @type {WeakMap<object, number>} */
const askedAt = new WeakMap();

/**
 * The page shows `order`, and the server says it is right as of `asked`, the
 * moment the question left.
 * @template {object} T
 * @param {T} order
 * @param {number} [asked]
 */
export function markOrderRead(order, asked = Date.now()) {
  askedAt.set(order, asked);
  return order;
}

/** @param {object} order */
export const orderReadRecently = (order) => Date.now() - (askedAt.get(order) ?? -Infinity) <= FRESH_MS;
