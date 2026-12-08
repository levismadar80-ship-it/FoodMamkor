// @ts-check

/**
 * Module:   owner-tool-items
 * Purpose:  The business's group buys and surprise bags as items of the
 *           «היום» and «הסתיימו» lists of the orders tab (MEH-4464). Sapir
 *           8/12: «הזמנות» is everything customers bought, one list with a
 *           type filter; setting a tool up stays in its own screen.
 * Touches:  GET /producers/me/group-buys · GET /producers/me/rescue/offers ·
 *           GET /producers/me/rescue/history (loadOwnerToolItems only).
 * Does NOT: carry who bought: the three reads return counts and codes, never
 *           a buyer (MEH-1651). Load for order staff (the routes are the
 *           owner's; staff hand-over is PR D of MEH-4461).
 * Related:  lib/product-orders.js (groupOrders, israelDay) ·
 *           components/dashboard/orders/OrdersBoard.jsx · ToolItemCard.jsx
 */

import api from "@/lib/api";
import { israelDay } from "@/lib/product-orders";
import { rescueBagsEnabled } from "@/lib/rescue";
import { parseNaiveUtc } from "@/lib/dates";

// The tools' own screens: a group buy opens its card there (?gb=<id>, MEH-4462).
const GROUP_BUYS_PATH = "/producer/dashboard/group-buys";
export const RESCUE_PATH = "/producer/dashboard/rescue";
export const groupBuyHref = (/** @type {string} */ id) => `${GROUP_BUYS_PATH}?gb=${encodeURIComponent(id)}`;

/** The filter's kinds, in chip order. `order` = an order made on the site. */
export const ITEM_KINDS = /** @type {const} */ (["order", "group_buy", "bag"]);

// Group buys still being collected: on «היום» when their pickup starts today.
const GROUP_BUY_LIVE = new Set(["open", "funded"]);
const GROUP_BUY_ENDED = new Set(["fulfilled", "cancelled"]);
// The same window as the bags' history route (OWNER_HISTORY_DAYS).
const ENDED_DAYS = 30;

/** "YYYY-MM-DD" `days` before `day` (both Israel calendar days). */
function dayMinus(day, days) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);

/** A group buy's times are naive UTC (no zone): an ISO instant, or null. */
const instant = (/** @type {unknown} */ v) => parseNaiveUtc(v)?.toISOString() ?? null;

/**
 * Today's and ended group buys and bags, each list in the order it is shown:
 * «היום» by pickup start, «הסתיימו» newest first.
 * @param {{ groupBuys?: any[], bagsToday?: any[], bagsHistory?: any[] } | null | undefined} raw
 * @param {Date} [now]
 * @returns {{ today: any[], done: any[] }}
 */
export function toolLists(raw, now = new Date()) {
  const today = israelDay(now.toISOString());
  const since = dayMinus(/** @type {string} */ (today), ENDED_DAYS);
  /** @type {any[]} */
  const todayItems = [];
  /** @type {any[]} */
  const doneItems = [];

  for (const gb of list(raw?.groupBuys)) {
    if (!gb?.id) continue;
    const startAt = instant(gb.pickup_starts_at);
    const startDay = startAt ? israelDay(startAt) : null;
    if (GROUP_BUY_LIVE.has(gb.status) && startDay === today) {
      todayItems.push({ kind: "group_buy", key: `gb-${gb.id}`, at: startAt, data: gb });
    } else if (GROUP_BUY_ENDED.has(gb.status)) {
      // A group buy with no pickup window ends at its deadline.
      const endAt = instant(gb.pickup_ends_at) ?? instant(gb.deadline);
      const endDay = endAt ? israelDay(endAt) : null;
      if (endDay && endDay >= since) doneItems.push({ kind: "group_buy", key: `gb-${gb.id}`, at: endAt, data: gb });
    }
  }
  for (const bag of list(raw?.bagsToday)) {
    if (!bag?.id || bag.date !== today || bag.status === "cancelled") continue;
    todayItems.push({ kind: "bag", key: `bag-${bag.id}`, at: bag.pickup_start, data: bag });
  }
  for (const bag of list(raw?.bagsHistory)) {
    if (!bag?.id || bag.status === "cancelled") continue;
    doneItems.push({ kind: "bag", key: `bag-${bag.id}`, at: bag.pickup_end, data: bag });
  }

  const time = (/** @type {any} */ item) => new Date(item.at ?? 0).getTime() || 0;
  todayItems.sort((a, b) => time(a) - time(b));
  doneItems.sort((a, b) => time(b) - time(a));
  return { today: todayItems, done: doneItems };
}

/** One owner read; a refusal (pilot off, 403) or a broken answer = none. */
async function read(/** @type {string} */ url) {
  try {
    const res = await api.get(url);
    return list(res?.data);
  } catch {
    return [];
  }
}

/** The three reads behind toolLists. Bags only where the pilot is on. */
export async function loadOwnerToolItems() {
  const bagsOn = rescueBagsEnabled();
  const [groupBuys, bagsToday, bagsHistory] = await Promise.all([
    read("/producers/me/group-buys"),
    bagsOn ? read("/producers/me/rescue/offers") : [],
    bagsOn ? read("/producers/me/rescue/history") : [],
  ]);
  return { groupBuys, bagsToday, bagsHistory };
}
