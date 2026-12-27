// @ts-check
/**
 * Module:   product-orders
 * Purpose:  The one place on-site ordering's business-side fetches, list
 *           groups and money/time formatting live, so the dashboard screens
 *           never re-derive them.
 * Touches:  GET/PUT /producers/me/order-settings · GET/PUT
 *           /producers/me/order-windows · GET /producers/me/product-orders ·
 *           POST /producers/me/product-orders/{id}/{action} ·
 *           GET /producers/{id}/order-menu (the slots a change may move to).
 * Does NOT: hold copy (every string is a `dashboard.producer.orders.*` key)
 *           and has NO build-time flag: the backend answers 404 on every
 *           route while PRODUCT_ORDERS_ENABLED is off, and `loadSettings`
 *           turns that 404 into `null`, which hides the tab and the page.
 *           One switch, on the server — no second env var to keep in step.
 * Related:  lib/generated/api.zod.js (response schemas, generated),
 *           backend/app/routers/product_order_business.py
 * History:  MEH-3316 (creation; stage 4 of MEH-3216); MEH-4033 (loadOrderHistory) · MEH-4233 (open and closed lists in one request each) · MEH-4296 (actMany, soldOutForDay)
 */

import api from "@/lib/api";
import {
  GetMyOrderSettingsProducersMeOrderSettingsGetResponse,
  GetMyOrderWindowsProducersMeOrderWindowsGetResponse,
  GetOrderHistoryProducersMeProductOrdersOrderIdHistoryGetResponse,
  GetOrderMenuProducersProducerIdOrderMenuGetResponse,
  ListBusinessOrdersProducersMeProductOrdersGetResponse,
  OrderBoardProducersMeProductOrdersBoardGetResponse,
} from "@/lib/generated/api.zod";
import { agorotToShekels, shekelsToAgorot } from "@/lib/money";
import { parseCostInput } from "@/lib/pricing-calculator"; // REUSES: how a money field reads «1,250.5»

import { MARKET, MARKET_TIME_ZONE } from "@/lib/site-region";  // MEH-4444
import { localMobile } from "@/lib/phone";  // MEH-4465
import { dateTimeFormat } from "@/lib/intl-cache";
import { addDays } from "@/lib/order-date";
import { israelDay, isWeighedUnit } from "@/lib/order-basics";
import { sumDigits } from "@/lib/utils";
import { withSeen } from "@/lib/use-seen";

export { israelDay };

const TZ = MARKET_TIME_ZONE;
// The server's page cap (product_order_business.py MAX_PAGE). A bigger limit
// answers 422 and the whole tab fails to load.
export const PAGE_LIMIT = 50;
// Fired after any order action, so the tab counter re-reads (use-orders-tab).
export const ORDERS_CHANGED_EVENT = "product-orders-changed";
// Accepted orders are read in full, page by page, up to this many pages each.
const MAX_OPEN_PAGES = 10;
/** A day / week / month view pages further than an open status: 5,000 orders (MEH-3962). */
const RANGE_PAGES = 100;
const NOT_FOUND = 404;

// The board's lists. `proposed` waits for the customer's answer and is shown
// only while it holds an order; `today` is a time filter over the open
// statuses, not a status. `waiting` (the business has to answer) is not a list
// of the board: it is the section above it (OrdersWaiting.jsx, Sapir 23/12).
export const LIST_KEYS = /** @type {const} */ (["proposed", "confirmed", "today", "done"]);
const GROUP_OF = {
  pending: "waiting",
  change_proposed: "proposed",
  confirmed: "confirmed",
  ready: "confirmed",
  handed: "done",
  declined: "done",
  cancelled: "done",
  expired: "done",
  no_show: "done",
};

/** When an order is cancelled unless answered; one with no deadline is last. @param {any} order */
function answerBy(order) {
  return order.expires_at ? new Date(order.expires_at).getTime() : Number.MAX_SAFE_INTEGER;
}

/**
 * Split orders into «מחכות לטיפול» and the board's lists. Each list keeps the
 * API's order (soonest slot first), except: `waiting` is by the time left to
 * answer, the nearest first; «הסתיימו» is newest first. A waiting order is not
 * in `today` too: its section stays on screen beside that list.
 * @param {any[]} orders
 * @param {Date} [now]
 * @returns {Record<string, any[]>}
 */
export function groupOrders(orders, now = new Date()) {
  /** @type {Record<string, any[]>} */
  const lists = { waiting: [], proposed: [], confirmed: [], today: [], done: [] };
  const today = israelDay(now.toISOString());
  for (const order of orders ?? []) {
    const group = GROUP_OF[/** @type {keyof typeof GROUP_OF} */ (order.status)];
    if (!group) continue;
    lists[group].push(order);
    if (group !== "done" && group !== "waiting" && israelDay(order.slot_start) === today) lists.today.push(order);
  }
  lists.done.reverse();
  lists.waiting.sort((a, b) => answerBy(a) - answerBy(b));
  return lists;
}

/**
 * MEH-4774: taken on, the hand-over window is over, and the business has not
 * said yet whether the order was handed over or nobody came. The review
 * request and the no-show count wait for that answer. Never closed for her:
 * a guess would ask a buyer who did not come to write a review. A parcel is
 * left out: its slot is the day it is sent, and it is still on its way after.
 * @param {any[]} orders
 * @param {Date} [now]
 */
export function pastDueOrders(orders, now = new Date()) {
  return (orders ?? []).filter(
    (order) =>
      ["confirmed", "ready"].includes(order.status) && order.fulfilment !== "shipping" && new Date(handoverOf(order).end) <= now,
  );
}

/** A sum as people read it: «1,840», «40.50». A field or a file: `shekelsPlain`. */
export function shekelsText(agorot) {
  if (typeof agorot !== "number" || !Number.isFinite(agorot)) return "";
  return sumDigits(agorotToShekels(agorot));
}

/** The same sum for a money field or a spreadsheet: no comma, so it reads back as a number. */
export function shekelsPlain(agorot) {
  if (typeof agorot !== "number" || !Number.isFinite(agorot)) return "";
  const value = agorotToShekels(agorot);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** «12.50» and the currency sign: shekelsText with the market's sign, for a sum outside a message. */
export const orderSumText = (/** @type {number} */ agorot) => `${shekelsText(agorot)}\u00A0${MARKET.currencySymbol}`;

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

/**
 * MEH-4572 chunk E: what a decline for «אזל המלאי» can mark sold out on the
 * site — the order's dishes and the add-ons picked on it, each once. A line
 * whose dish was deleted, and an add-on copied before ids were kept, have no
 * id and are left out.
 * @param {{ items?: { product_id?: string | null, name: string, options?: { id?: string | null, group: string, name: string }[] }[] }} order
 * @returns {{ dishes: { id: string, name: string }[], addOns: { id: string, name: string, group: string }[] }}
 */
export function soldOutChoices(order) {
  /** @type {Map<string, { id: string, name: string }>} */
  const dishes = new Map();
  /** @type {Map<string, { id: string, name: string, group: string }>} */
  const addOns = new Map();
  for (const line of order.items ?? []) {
    if (line.product_id && !dishes.has(line.product_id)) dishes.set(line.product_id, { id: line.product_id, name: line.name });
    for (const o of line.options ?? []) {
      if (o.id && !addOns.has(o.id)) addOns.set(o.id, { id: o.id, name: o.name, group: o.group });
    }
  }
  return { dishes: [...dishes.values()], addOns: [...addOns.values()] };
}

/**
 * Why an order's price is not final yet (MEH-3974): "weighed" when an
 * estimated line is sold by weight, "range" when every estimate is a price
 * range on a unit product, null when the price is exact.
 * @param {{ price_unit?: string, price_is_estimate?: boolean }[] | null | undefined} lines
 * @returns {"weighed" | "range" | null}
 */
export function estimateKind(lines) {
  const estimates = (lines ?? []).filter((line) => line.price_is_estimate);
  if (estimates.length === 0) return null;
  return estimates.some((line) => isWeighedUnit(line.price_unit)) ? "weighed" : "range";
}

/** What the buyer pays: the final total once set, else the estimate, plus delivery. */
export function toPayAgorot(order) {
  const goods = order.final_total_agorot ?? order.estimated_total_agorot ?? 0;
  return goods + (order.delivery_fee_agorot ?? 0);
}

const NO_DEAL = new Set(["declined", "cancelled", "expired"]);

/** The order fell through with nothing paid, so no amount is shown (MEH-4467). */
export function nothingOwed(order) {
  return NO_DEAL.has(order.status) && !order.paid_at && !order.paid_agorot;
}

/** «סה״כ» and not «לתשלום»: paid, not collected, or fallen through (MEH-4467). */
export function totalKey(order) {
  return order.paid_at || order.status === "no_show" || NO_DEAL.has(order.status) ? "total_paid" : "total";
}

/** HH:MM on the Israel clock. */
export function hhmm(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return dateTimeFormat(MARKET.locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ,
  }).format(d);
}

// Unicode isolates: "from–until" is ONE left-to-right unit. Without them an
// RTL line shows the two times swapped ("22:08–21:08" for 21:08 to 22:08).
const LRI = "\u2066";
const PDI = "\u2069";

/**
 * The two ends of a time range, isolated as one LTR run. Pass them as the
 * {from} / {until} of a message whose text puts the dash between them.
 * @param {string} startIso
 * @param {string} endIso
 * @returns {{ from: string, until: string }}
 */
export function rangeEnds(startIso, endIso) {
  return { from: `${LRI}${hhmm(startIso)}`, until: `${hhmm(endIso)}${PDI}` };
}

/**
 * MEH-4012: when an order is handed over. A day order («השעה בתיאום») gets
 * its hour when the business confirms it; until then `open` is true and only
 * the day is known (the slot is the day's span, never shown as an hour).
 * @param {{ slot_start: string, slot_end: string, time_coordinated?: boolean, handover_start?: string | null, handover_end?: string | null }} order
 * @returns {{ start: string, end: string, open: boolean }}
 */
export function handoverOf(order) {
  return {
    start: order.handover_start ?? order.slot_start,
    end: order.handover_end ?? order.slot_end,
    open: Boolean(order.time_coordinated && !order.handover_start),
  };
}

/**
 * An order that has a day and no hour to show: a parcel (MEH-4293; its slot is
 * the whole working day) or a day order whose hour is not agreed yet (MEH-4012).
 * @param {{ fulfilment?: string, slot_start: string, slot_end: string, time_coordinated?: boolean, handover_start?: string | null }} order
 */
export const hasNoHour = (order) => order.fulfilment === "shipping" || handoverOf(order).open;

/** «יום שישי 20.11» — the day of a slot, on the Israel clock. */
export function dayLabel(iso, locale = "he") {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const weekday = dateTimeFormat(locale === "en" ? "en-GB" : MARKET.locale, {
    weekday: "long",
    timeZone: TZ,
  }).format(d);
  const [, month, day] = (israelDay(iso) ?? "").split("-");
  return `${weekday} ${Number(day)}.${Number(month)}`;
}

/**
 * A day as a compact tile (MEH-4600): the short weekday above the date.
 * `rel` is "today" / "tomorrow" on the Israel clock, so the caller can say
 * «היום» / «מחר» instead of the weekday, as Wolt and Ontopo do.
 * @param {string} iso
 * @param {{ locale?: string, today?: string }} [opts] today: "YYYY-MM-DD", injectable
 * @returns {{ weekday: string, date: string, rel: "today" | "tomorrow" | null }}
 */
export function dayTile(iso, { locale = "he", today = israelDay(new Date().toISOString()) ?? "" } = {}) {
  const key = israelDay(iso);
  if (!key) return { weekday: "", date: "", rel: null };
  // "short" in Hebrew is «יום ג׳»: the tile keeps «ג׳» (and «שבת»).
  const weekday = dateTimeFormat(locale === "en" ? "en-GB" : MARKET.locale, { weekday: "short", timeZone: TZ })
    .format(new Date(iso))
    .replace(/^יום\s+/, "");
  const [, month, date] = key.split("-");
  /** @type {"today" | "tomorrow" | null} */
  let rel = null;
  if (key === today) rel = "today";
  else if (today && key === addDays(today, 1)) rel = "tomorrow";
  return { weekday, date: `${Number(date)}.${Number(month)}`, rel };
}

/**
 * Ordering is set up once it is switched on and has a hand-over window.
 * From then the settings cards start closed and the tab opens on the orders.
 * @param {{ enabled?: boolean, business_id_number?: string | null, time_mode?: string } | null} settings
 * @param {unknown[]} windows
 */
export function isSetUp(settings, windows) {
  // MEH-3216: without «מספר עוסק» the business takes no orders, so it is not set up.
  // MEH-4012: a day-only business («השעה בתיאום») needs no window: buyers
  // pick a day and she agrees the hour (pickup at her address any day).
  return Boolean(settings?.enabled && settings?.business_id_number) && (windows.length > 0 || settings?.time_mode === "day");
}

/**
 * A buyer's phone as an Israeli reads it: "972501234567" → "050-123-4567".
 * Anything that is not an Israeli mobile in that shape stays international
 * ("+44…"), so a foreign number is never mangled into a wrong local one.
 * @param {string} digits — E.164 without the "+", as the API sends it
 */
export function localPhone(digits) {
  const d = String(digits ?? "").replace(/\D/g, "");
  // MEH-4465: only the international form counts as the market's here (the
  // API sends E.164 without «+»), so «44…» is never read as a local number.
  return (d.startsWith(MARKET.phoneCountryCode) && localMobile(d)) || `+${d}`;
}

/**
 * Shekels typed by the owner → agorot: null when empty, NaN when not an
 * amount. The one money-field reader of the dashboard (MEH-3962): «12,50» and
 * «1,250» read as the pricing calculator reads them, a third decimal or an
 * amount over `maxShekels` is refused rather than rounded or clipped.
 * @param {unknown} text @param {number} [maxShekels]
 */
export function agorotFromInput(text, maxShekels = Number.POSITIVE_INFINITY) {
  const clean = String(text ?? "").trim();
  if (clean === "") return null;
  const value = parseCostInput(clean);
  const decimals = (String(value).split(".")[1] || "").length;
  if (!Number.isFinite(value) || value < 0 || value > maxShekels || decimals > 2) return Number.NaN;
  return shekelsToAgorot(value);
}

/**
 * The settings, or null when ordering does not exist on this server (404).
 * Any other failure throws, so the caller can show its error state.
 */
export async function loadSettings() {
  try {
    const { data } = await api.get("/producers/me/order-settings");
    return GetMyOrderSettingsProducersMeOrderSettingsGetResponse.parse(data);
  } catch (err) {
    if (/** @type {any} */ (err)?.response?.status === NOT_FOUND) return null;
    throw err;
  }
}

/** @param {Record<string, any>} body the whole form (every field required) */
export async function saveSettings(body) {
  const { data } = await api.put("/producers/me/order-settings", body);
  return GetMyOrderSettingsProducersMeOrderSettingsGetResponse.parse(data);
}

/** The week, and whether a delivery can be priced at all (MEH-3970). */
export async function loadWindows() {
  const { data } = await api.get("/producers/me/order-windows");
  const week = GetMyOrderWindowsProducersMeOrderWindowsGetResponse.parse(data);
  return {
    windows: week.windows,
    deliveryPriced: week.delivery_priced,
    pickupPoints: week.pickup_points ?? [],
    deliveryZones: week.delivery_zones ?? [], // MEH-4233
  };
}

/** @param {any[]} windows the whole week @param {any[]} [opened] the week the form was opened with (MEH-3625) */
export async function saveWindows(windows, opened) {
  const { data } = await api.put("/producers/me/order-windows", withSeen({ windows }, { windows: opened }));
  return GetMyOrderWindowsProducersMeOrderWindowsGetResponse.parse(data).windows;
}

/** @param {Record<string, any>} params */
async function ordersPage(params) {
  const { data } = await api.get("/producers/me/product-orders", { params });
  return ListBusinessOrdersProducersMeProductOrdersGetResponse.parse(data);
}

/** Every order of one status, soonest first, paged under the cap (the day sheet's accepted orders). */
async function allOf(/** @type {string} */ status) {
  return allPages({ status });
}

/**
 * Every page of one query, under the cap.
 * @param {Record<string, string | string[]>} query @param {number} [maxPages]
 */
async function allPages(query, maxPages = MAX_OPEN_PAGES) {
  const orders = [];
  for (let page = 0; page < maxPages; page += 1) {
    const got = await ordersPage({ ...query, limit: PAGE_LIMIT, offset: page * PAGE_LIMIT });
    orders.push(...got.orders);
    if (orders.length >= got.total || got.orders.length === 0) break;
  }
  return orders;
}

/** MEH-3964: the first page of orders waiting for an answer — the open board's one-request check. */
export async function loadPendingPage() {
  return ordersPage({ status: "pending", limit: PAGE_LIMIT });
}

/**
 * The orders the tab shows: every open one, the latest page of each closed
 * status, and every owed one (MEH-3962), in one request (MEH-4518, GET
 * /board). It was ~15 requests, one per status, and a few reloads in a minute
 * passed the list's 120/minute.
 */
export async function loadOrders() {
  const { data } = await api.get("/producers/me/product-orders/board");
  return OrderBoardProducersMeProductOrdersBoardGetResponse.parse(data).orders;
}

/**
 * Every order whose slot starts between two Israel days, both included — the
 * day / week / month view (lib/order-calendar.js). Refs MEH-3962.
 * @param {string} from "YYYY-MM-DD" @param {string} to "YYYY-MM-DD"
 */
export async function loadOrdersBetween(from, to) {
  // The server allows 42 days at most, so a month's orders are bounded by
  // what the business takes; the open board's 500 cap would cut them short.
  return allPages({ from, to }, RANGE_PAGES);
}

/** MEH-3770: every order the business already accepted (confirmed, ready). */
export async function loadAcceptedOrders() {
  const lists = await Promise.all(["confirmed", "ready"].map((status) => allOf(status)));
  return lists.flat();
}

/** How many orders wait for an answer (the tab's counter). */
export async function pendingCount() {
  const { data } = await api.get("/producers/me/product-orders", {
    params: { status: "pending", limit: 1 },
  });
  return ListBusinessOrdersProducersMeProductOrdersGetResponse.parse(data).total;
}

/**
 * One business action. Returns the updated order (the server's view).
 * @param {string} orderId
 * @param {"confirm"|"decline"|"propose-change"|"ready"|"handed"|"no-show"|"undo-no-show"|"cancel"} action
 * @param {Record<string, any>} [body]
 */
export async function act(orderId, action, body = {}) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/${action}`, body);
  return data;
}

/**
 * MEH-4296: «לאשר» or «מוכנה לאיסוף» for several orders at once. Each moves
 * as its own button would move it; one that cannot move is left as it was
 * and counted in `skipped`.
 * @param {"confirm"|"ready"} action
 * @param {string[]} orderIds
 * @returns {Promise<{ orders: any[], skipped: number }>}
 */
export async function actMany(action, orderIds) {
  const { data } = await api.post("/producers/me/product-orders/bulk", { action, order_ids: orderIds });
  return data;
}

/**
 * MEH-4858: these pending orders were on the board's screen. Answers
 * { seen } — how many were stamped now (lib/use-order-seen.js sends it).
 * @param {string[]} orderIds
 */
export async function markSeen(orderIds) {
  const { data } = await api.post("/producers/me/product-orders/seen", { order_ids: orderIds });
  return data;
}

/**
 * MEH-4296: «נגמר» — the product off every open order of `day` (YYYY-MM-DD).
 * Answers { changed, closed, skipped, asked, marked } (schemas/product_order_sold_out.py).
 * With `orderId`, only that order: she has spoken to its buyer (MEH-4875).
 * @param {string} productId @param {string} day @param {string} [orderId]
 */
export async function soldOutForDay(productId, day, orderId) {
  const { data } = await api.post("/producers/me/product-orders/sold-out", { product_id: productId, day, ...(orderId ? { order_id: orderId } : {}) });
  return data;
}

/**
 * MEH-4033: «היסטוריית ההזמנה» — one order's status changes, oldest first.
 * @param {string} orderId
 */
export async function loadOrderHistory(orderId) {
  const { data } = await api.get(`/producers/me/product-orders/${orderId}/history`);
  return GetOrderHistoryProducersMeProductOrdersOrderIdHistoryGetResponse.parse(data).events;
}

/**
 * The slots a proposed change may move to (the business's own windows).
 * Refs MEH-4467: the public menu of a hidden test business is a 404 to its
 * owner, so a refused read asks the owner's own preview (the same slots).
 */
export async function offeredSlots(producerId) {
  return (await loadMenuForOwner(producerId)).slots ?? [];
}

/** The business's order menu, or its own preview when the public one is refused. @param {string} producerId */
export async function loadMenuForOwner(producerId) {
  const { data } = await api
    .get(`/producers/${producerId}/order-menu`)
    .catch(() => api.get("/producers/me/order-menu/preview"));
  return GetOrderMenuProducersProducerIdOrderMenuGetResponse.parse(data);
}

/**
 * A list read on its own (the calendar's range, a search), with every order
 * answered since on the page's board in its new state: one approved in
 * «מחכות לטיפול» must not stay below it as waiting, with a live «לאשר».
 * @param {any[]} loaded @param {any[]} board
 */
export function withAnswers(loaded, board) {
  const answered = new Map(board.filter((o) => o.status !== "pending").map((o) => [o.id, o]));
  return loaded.map((o) => (o.status === "pending" && answered.get(o.id)) || o);
}
