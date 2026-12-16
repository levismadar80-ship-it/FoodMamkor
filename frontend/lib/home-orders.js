// @ts-check
/**
 * Module:   home-orders
 * Purpose:  Which of the signed-in buyer's orders the home page shows
 *           (MEH-4697): the running ones in the «הזמנה פעילה» bar, and the
 *           newest finished order per business in the «להזמין שוב» shelf.
 * Does NOT: read the API (lib/use-home-orders.js) or draw anything
 *           (app/[locale]/home/HomeOrderAgain.jsx). Which statuses are
 *           running is lib/my-orders-merge.js `ORDER_CLOSED`; whether an
 *           order can be ordered again is lib/order-again.js `canOrderAgain`.
 * History:  MEH-4697 (creation)
 */

import { ORDER_CLOSED } from "@/lib/my-orders-merge";
import { canOrderAgain } from "@/lib/order-again";

/** The most cards in the shelf; «כל ההזמנות» opens the rest. */
export const ORDER_AGAIN_MAX = 10;

/** @param {string | undefined} iso */
const ms = (iso) => {
  const time = new Date(iso ?? "").getTime();
  return Number.isNaN(time) ? 0 : time;
};

/**
 * The orders still running, soonest hand-over first.
 * @template {{ status: string, slot_start?: string }} T
 * @param {T[]} orders
 * @returns {T[]}
 */
export function activeOrders(orders) {
  return orders.filter((o) => !ORDER_CLOSED.has(o.status)).toSorted((first, second) => ms(first.slot_start) - ms(second.slot_start));
}

/**
 * One card per business: its newest finished order with a product that still
 * exists. Newest business first.
 * @template {{ producer_id: string, status: string, created_at?: string, items?: any[] }} T
 * @param {T[]} orders
 * @returns {T[]}
 */
export function orderAgainList(orders) {
  const seen = new Set();
  const out = [];
  const newestFirst = orders.toSorted((first, second) => ms(second.created_at) - ms(first.created_at));
  for (const o of newestFirst) {
    if (seen.has(o.producer_id) || !canOrderAgain(o)) continue;
    seen.add(o.producer_id);
    out.push(o);
  }
  return out.slice(0, ORDER_AGAIN_MAX);
}
