// @ts-check
/**
 * Module:   order-day
 * Purpose:  The owner's day sheet, as data: which days have accepted orders,
 *           the orders of one day, and how they split into pickup places and
 *           delivery zones, the deliveries in driving order (city, then street).
 * Touches:  nothing — pure functions over the orders the page already read
 *           (lib/product-orders.js loadAcceptedOrders).
 * Does NOT: count what to pack (the server's prep list does,
 *           lib/daily-stock-owner.js) or build a navigation link
 *           (lib/nav-links.js addressNavLinks).
 * Related:  components/dashboard/orders/OrderDaySheet.jsx,
 *           app/[locale]/producer/dashboard/orders/day/page.js
 * History:  MEH-4201 (creation; delivery days stage 3b)
 */

import { handoverOf, israelDay } from "@/lib/product-orders";
import { collator } from "@/lib/intl-cache";

/**
 * The Israel days that have an accepted order, from `today` on, soonest first.
 * @param {any[]} orders
 * @param {string} today "YYYY-MM-DD" on the Israel clock
 * @returns {string[]}
 */
export function orderDays(orders, today) {
  const days = new Set();
  for (const order of orders) {
    const day = israelDay(order.slot_start);
    if (day && day >= today) days.add(day);
  }
  return [...days].sort();
}

// One collator for every comparison of a sort (MEH-4167).
const BY_TEXT = collator("he", { numeric: true });

/**
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
function byText(a, b) {
  return BY_TEXT.compare(a ?? "", b ?? "");
}

/** Soonest slot first (a day order: its agreed hour, MEH-4012), then by name,
 * so the list reads like the day goes. */
function bySlot(a, b) {
  const at = (/** @type {any} */ order) => Date.parse(handoverOf(order).start);
  return at(a) - at(b) || byText(a.customer_name, b.customer_name);
}

/** The order a driver goes in: city, then street, then the slot. */
function byRoute(a, b) {
  return byText(a.delivery_city, b.delivery_city) || byText(a.delivery_address, b.delivery_address) || bySlot(a, b);
}

/**
 * Orders under one heading each. A key of "" is the orders with no named
 * place (a business with one place, or an order from before places existed);
 * that group comes first and carries no heading of its own.
 * @param {any[]} orders
 * @param {(order: any) => string} keyOf
 * @param {(a: any, b: any) => number} sort
 * @returns {{ label: string, orders: any[] }[]}
 */
function groupBy(orders, keyOf, sort) {
  /** @type {Map<string, any[]>} */
  const groups = new Map();
  for (const order of orders) {
    const key = keyOf(order);
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : byText(a, b)))
    .map(([label, list]) => ({ label, orders: [...list].sort(sort) }));
}

/**
 * One day's accepted orders, split for the sheet: pickups by place, then
 * deliveries by zone. Both group by the order's place_label.
 * @param {any[]} orders every accepted order
 * @param {string} day "YYYY-MM-DD" on the Israel clock
 * @returns {{ count: number, pickups: { label: string, orders: any[] }[], deliveries: { label: string, orders: any[] }[] }}
 */
export function groupDay(orders, day) {
  const mine = orders.filter((order) => israelDay(order.slot_start) === day);
  // MEH-4293: a parcel goes with the deliveries (an address, sorted by city).
  const pickups = mine.filter((order) => order.fulfilment === "pickup" || !order.fulfilment);
  const deliveries = mine.filter((order) => order.fulfilment === "delivery" || order.fulfilment === "shipping");
  return {
    count: mine.length,
    pickups: groupBy(pickups, (order) => (order.place_label ?? "").trim(), bySlot),
    deliveries: groupBy(deliveries, (order) => (order.place_label ?? "").trim(), byRoute),
  };
}
