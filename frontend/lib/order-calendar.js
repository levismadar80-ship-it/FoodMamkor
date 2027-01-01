// @ts-check
/**
 * Module:   order-calendar
 * Purpose:  The owner orders board by date: which days a day / week / month
 *           view covers, the orders of each day with its count and sum, and
 *           the three numbers above the view (orders, their sum, what is still
 *           to collect). Inspired by Cake it's «יומן הזמנות» (Sapir 9/12/2026).
 * Touches:  nothing — pure functions over the orders the page loads.
 * Does NOT: load orders (lib/product-orders.js loadOrdersBetween) or render
 *           (components/dashboard/orders/OrdersCalendar.jsx).
 * Related:  lib/product-orders.js israelDay / toPayAgorot (REUSES: the day of
 *           an order and what the buyer pays), lib/order-paid.js
 * History:  Refs MEH-3962 (creation, 9/12/2026)
 *
 * Days are "YYYY-MM-DD" strings on the Israel calendar; day math is
 * lib/order-date.js addDays (UTC calendar arithmetic, no clock read).
 */

import { addDays } from "@/lib/order-date";
import { leftAgorot } from "@/lib/order-payments";
import { handoverOf, israelDay, toPayAgorot } from "@/lib/product-orders";
import { isOwed } from "@/lib/order-paid";
import { ORDER_CALLED_OFF_STATUSES, ORDER_OPEN_STATUSES, ORDER_STATUSES } from "@/lib/server-lists";

export const VIEWS = /** @type {const} */ (["day", "week", "month"]);
const WEEK_DAYS = 7;
const MONTHS = 12;

/** Orders that happen (or happened): a refused, cancelled or expired one is not on the calendar. */
const ON_CALENDAR = new Set(ORDER_STATUSES.filter((status) => !ORDER_CALLED_OFF_STATUSES.includes(status)));
/** What counts in the sums: an order the business took and did not lose. */
const COUNTED = new Set([...ORDER_OPEN_STATUSES, "handed"]);
/** Still to collect: an accepted order not marked paid. */

/** 0 = Sunday, the first day of the Israeli week. @param {string} day */
const weekday = (day) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};

/** The 1st of the month `step` months from `day`'s. @param {string} day @param {number} step */
function monthStart(day, step) {
  const [y, m] = day.split("-").map(Number);
  const index = y * MONTHS + (m - 1) + step;
  const month = String((index % MONTHS) + 1).padStart(2, "0");
  return `${Math.floor(index / MONTHS)}-${month}-01`;
}

/**
 * The days a view shows around `anchor`.
 * @param {"day"|"week"|"month"} view
 * @param {string} anchor
 * @returns {{ from: string, to: string }}
 */
export function rangeOf(view, anchor) {
  if (view === "week") {
    const from = addDays(anchor, -weekday(anchor));
    return { from, to: addDays(from, WEEK_DAYS - 1) };
  }
  if (view === "month") {
    const from = monthStart(anchor, 0);
    return { from, to: addDays(monthStart(anchor, 1), -1) };
  }
  return { from: anchor, to: anchor };
}

/**
 * The anchor one step back (-1) or on (+1).
 * @param {"day"|"week"|"month"} view
 * @param {string} anchor
 * @param {number} step
 */
export function shift(view, anchor, step) {
  if (view === "week") return addDays(anchor, step * WEEK_DAYS);
  if (view === "month") return monthStart(anchor, step);
  return addDays(anchor, step);
}

/** @param {any[]} orders */
const sumOf = (orders) => orders.filter((o) => COUNTED.has(o.status)).reduce((s, o) => s + toPayAgorot(o), 0);

/**
 * The days that have orders, in date order, each with its orders (by time),
 * how many count and their sum.
 * @param {any[]} orders
 * @returns {{ day: string, orders: any[], count: number, totalAgorot: number }[]}
 */
export function dayGroups(orders) {
  /** @type {Map<string, any[]>} */
  const byDay = new Map();
  for (const order of orders ?? []) {
    if (!ON_CALENDAR.has(order.status)) continue;
    const day = israelDay(order.slot_start);
    if (!day) continue;
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)?.push(order);
  }
  return [...byDay.keys()].sort().map((day) => {
    const list = (byDay.get(day) ?? []).sort((a, b) => handoverOf(a).start.localeCompare(handoverOf(b).start));
    return { day, orders: list, count: list.filter((o) => COUNTED.has(o.status)).length, totalAgorot: sumOf(list) };
  });
}

/**
 * The three numbers above the view.
 * @param {any[]} orders
 */
export function summary(orders) {
  const list = (orders ?? []).filter((o) => COUNTED.has(o.status));
  // The server decides what is still owed (product_order_paid.is_owed).
  const toCollect = list.filter(isOwed);
  return {
    count: list.length,
    totalAgorot: sumOf(list),
    toCollectAgorot: toCollect.reduce((s, o) => s + leftAgorot(o), 0),
  };
}
