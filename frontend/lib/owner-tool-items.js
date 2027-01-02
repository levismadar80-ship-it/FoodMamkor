// @ts-check

/**
 * Module:   owner-tool-items
 * Purpose:  The business's group buys and surprise bags as items of the
 *           «היום» and «הסתיימו» lists of the orders tab (MEH-4464). Sapir
 *           8/12: «הזמנות» is everything customers bought, one list with a
 *           type filter; setting a tool up stays in its own screen.
 * Touches:  GET /producers/me/group-buys · GET /producers/me/rescue/offers ·
 *           GET /producers/me/rescue/history (loadOwnerToolItems);
 *           GET /producers/me/group-buys · GET /producers/me/rescue/orders
 *           (loadStaffToolItems: the reads order staff may make, MEH-4461).
 * Does NOT: carry who bought: the reads return counts and codes, never a
 *           buyer (MEH-1651).
 * Related:  lib/product-orders.js (groupOrders, israelDay) ·
 *           components/dashboard/orders/OrdersBoard.jsx · ToolItemCard.jsx
 */

import api from "@/lib/api";
import { israelDay } from "@/lib/product-orders";
import { rescueBagsEnabled } from "@/lib/rescue";
import { parseNaiveUtc } from "@/lib/dates";
import { israelDaysBetween } from "@/lib/israel-date";
import { GROUP_BUY_ENDED_STATUSES, GROUP_BUY_LIVE_STATUSES } from "@/lib/server-lists";

// The tools' own screens: a group buy opens its card there (?gb=<id>, MEH-4462).
const GROUP_BUYS_PATH = "/producer/dashboard/group-buys";
export const RESCUE_PATH = "/producer/dashboard/rescue";
export const groupBuyHref = (/** @type {string} */ id) => `${GROUP_BUYS_PATH}?gb=${encodeURIComponent(id)}`;

/** The filter's kinds, in chip order. `order` = an order made on the site. */
export const ITEM_KINDS = /** @type {const} */ (["order", "group_buy", "bag"]);

// Group buys still being collected: on «היום» when their pickup starts today.
const GROUP_BUY_LIVE = new Set(GROUP_BUY_LIVE_STATUSES);
const GROUP_BUY_ENDED = new Set(GROUP_BUY_ENDED_STATUSES);
// The same window as the bags' history route (OWNER_HISTORY_DAYS).
const ENDED_DAYS = 30;

const list = (/** @type {unknown} */ v) => (Array.isArray(v) ? v : []);

/** A group buy's times are naive UTC (no zone): an ISO instant, or null. */
const instant = (/** @type {unknown} */ v) => parseNaiveUtc(v)?.toISOString() ?? null;

/** Where one group buy goes: today's list, the ended list, or neither. */
function groupBuyItem(/** @type {any} */ gb, /** @type {string} */ today, /** @type {Date} */ now) {
  const item = { kind: "group_buy", key: `gb-${gb.id}`, data: gb };
  const startAt = instant(gb.pickup_starts_at);
  const startDay = startAt ? israelDay(startAt) : null;
  if (GROUP_BUY_LIVE.has(gb.status) && startDay === today) return { today: { ...item, at: startAt } };
  if (!GROUP_BUY_ENDED.has(gb.status)) return {};
  // A group buy with no pickup window ends at its deadline.
  const endAt = instant(gb.pickup_ends_at) ?? instant(gb.deadline);
  const recent = endAt && israelDaysBetween(new Date(endAt), now) <= ENDED_DAYS;
  return recent ? { done: { ...item, at: endAt } } : {};
}

/**
 * Today's and ended group buys and bags, each list in the order it is shown:
 * «היום» by pickup start, «הסתיימו» newest first.
 * @param {{ groupBuys?: any[], bagsToday?: any[], bagsHistory?: any[] } | null | undefined} raw
 * @param {Date} [now]
 * @returns {{ today: any[], done: any[] }}
 */
export function toolLists(raw, now = new Date()) {
  const today = israelDay(now.toISOString());
  /** @type {any[]} */
  const todayItems = [];
  /** @type {any[]} */
  const doneItems = [];

  for (const gb of list(raw?.groupBuys)) {
    if (!gb?.id) continue;
    const item = groupBuyItem(gb, today, now);
    if (item.today) todayItems.push(item.today);
    if (item.done) doneItems.push(item.done);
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
async function listOrNone(/** @type {Promise<any>} */ request) {
  try {
    const res = await request;
    return list(res?.data);
  } catch {
    // a refusal (pilot off, 403) means none; a 5xx was reported by lib/api.js
    return [];
  }
}

/** The three reads behind toolLists. Bags only where the pilot is on. */
export async function loadOwnerToolItems() {
  const bagsOn = rescueBagsEnabled();
  // Each call names its route in full, so the API contract scan sees the caller.
  const [groupBuys, bagsToday, bagsHistory] = await Promise.all([
    listOrNone(api.get("/producers/me/group-buys")),
    bagsOn ? listOrNone(api.get("/producers/me/rescue/offers")) : [],
    bagsOn ? listOrNone(api.get("/producers/me/rescue/history")) : [],
  ]);
  return { groupBuys, bagsToday, bagsHistory };
}

/**
 * MEH-4461: today's bag reservations as one item per bag, the shape toolLists
 * reads, plus the reservations themselves for the codes list. Order staff
 * cannot read the owner's offers, only the reservations (codes, no buyer).
 * @param {any[]} rows  GET /producers/me/rescue/orders
 * @param {string} today  the Israel day, YYYY-MM-DD
 */
export function bagsFromReservations(rows, today) {
  /** @type {Map<string, any>} */
  const bags = new Map();
  for (const row of list(rows)) {
    if (!row?.offer_id || row.date !== today) continue;
    const bag = bags.get(row.offer_id) ?? {
      id: row.offer_id, date: row.date, status: "active", item_name: null,
      pickup_start: row.pickup_start, pickup_end: row.pickup_end, qty_total: 0, qty_left: 0, orders: [],
    };
    bag.orders.push(row);
    if (row.status !== "cancelled") bag.qty_total += row.qty ?? 0;
    bags.set(row.offer_id, bag);
  }
  return [...bags.values()].filter((bag) => bag.qty_total > 0);
}

/** The order staff's reads behind toolLists: group buys and today's bag codes. */
export async function loadStaffToolItems(now = new Date()) {
  const bagsOn = rescueBagsEnabled();
  const [groupBuys, reservations] = await Promise.all([
    listOrNone(api.get("/producers/me/group-buys")),
    bagsOn ? listOrNone(api.get("/producers/me/rescue/orders")) : [],
  ]);
  return { groupBuys, bagsToday: bagsFromReservations(reservations, israelDay(now.toISOString())), bagsHistory: [] };
}
