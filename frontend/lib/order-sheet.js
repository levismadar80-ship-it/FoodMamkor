// @ts-check
/**
 * Module:   order-sheet
 * Purpose:  What the order sheet needs that is not a screen: which ways of
 *           getting the order and which slots to offer, the cancel deadline,
 *           the request bodies, and the three calls (phone code, quote, send).
 * Touches:  POST /product-orders/phone-code · POST /product-orders/quote ·
 *           POST /product-orders. MEH-4200: the business adding an order it
 *           took by phone: POST /producers/me/product-orders/manual(/quote).
 * Does NOT: price anything — the quote route does, with the order route's own
 *           pricing — and keeps no copy (every string is a
 *           `producer.detail.order_sheet.*` key in the component).
 * Related:  components/public/OrderSheet.jsx (the form), lib/order-cart.js
 *           (the picks), backend/app/routers/product_order_buyer.py
 * History:  MEH-3216 stage 5c (creation); MEH-4200 (`manual`: the owner's
 *           own routes, no code, no minimum)
 */

import { z } from "zod";

import api from "@/lib/api";
import { buyerLocaleOptions } from "@/lib/buyer-locale"; // MEH-4467
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache"; // MEH-3698
import { QuoteOrderRouteProductOrdersQuotePostResponse } from "@/lib/generated/api.zod";
import { fullAddress } from "@/lib/address-line"; // MEH-4467
import { splitKey } from "@/lib/product-variants";
import { giftBody } from "@/lib/order-gift"; // MEH-4876
import { rememberAddedOrder } from "@/lib/added-order";  // MEH-4200
import { freeItemsBody } from "@/lib/manual-free-lines"; // MEH-4518
import { nationalFor } from "@/lib/phone";  // MEH-4465
import { ORDER_FULFILMENTS } from "@/lib/server-lists";
import { pickupPointName } from "@/lib/pickup-point-name";
import { humanCheck } from "@/lib/human-check"; // MEH-4467

const HOUR_MS = 60 * 60 * 1000;

// Only the two fields the redirect needs (the generated buyer-view schema is
// zod/mini, which has no .pick): a new buyer-view field must not turn a sent
// order into an error on the buyer's screen.
const SentOrder = z.object({ id: z.uuid(), status_token: z.string().min(20) });

/** @typedef {import("@/lib/order-cart").OrderMenu} OrderMenu */
/** @typedef {OrderMenu["slots"][number]} MenuSlot */
/** @typedef {(typeof ORDER_FULFILMENTS)[number]} Fulfilment MEH-4293: «shipping» = «משלוח לכל הארץ» */

/**
 * The ways to get the order that have at least one slot, pickup first.
 * @param {OrderMenu} menu
 * @param {boolean} hasAlcohol
 * @returns {Fulfilment[]}
 */
export function fulfilmentsOffered(menu, hasAlcohol) {
  return ORDER_FULFILMENTS.filter(
    (kind) => slotsFor(menu, kind, hasAlcohol).length > 0,
  );
}

/**
 * MEH-4293: «משלוח לכל הארץ» only when every product in the cart is one the
 * business marked as able to travel (the server refuses the rest, 409).
 * @param {Fulfilment[]} ways
 * @param {{ picks: Record<string, number>, byId: Map<string, { ships?: boolean }>, split: (key: string) => { productId: string } }} cart
 * @returns {Fulfilment[]}
 */
export function withShippable(ways, { picks, byId, split }) {
  const all = Object.keys(picks).every((key) => byId.get(split(key).productId)?.ships);
  return all ? ways : ways.filter((way) => way !== "shipping");
}

/**
 * The slots of one way, in time order. An order with alcohol sees only the
 * slots the server allows alcohol in (no 23:00–06:00), so she cannot pick one
 * the server would refuse.
 * @param {OrderMenu} menu
 * @param {Fulfilment} fulfilment
 * @param {boolean} hasAlcohol
 * @returns {MenuSlot[]}
 */
export function slotsFor(menu, fulfilment, hasAlcohol) {
  return menu.slots
    .filter((s) => s.fulfilment === fulfilment && (!hasAlcohol || s.alcohol_ok))
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/**
 * Until when the buyer may cancel a confirmed order: the slot start minus
 * the business's cutoff. ISO string, or null for an unreadable start.
 * @param {string} slotStart
 * @param {number} cutoffHours
 */
export function cancelDeadline(slotStart, cutoffHours) {
  const start = Date.parse(slotStart);
  if (Number.isNaN(start)) return null;
  return new Date(start - cutoffHours * HOUR_MS).toISOString();
}

/**
 * True when that moment is already behind her: ordering for tomorrow morning
 * from a business with a 24-hour cutoff. The sheet then says so, and does not
 * name a time that passed as one she can still cancel by.
 * @param {string} deadline
 * @param {number} now epoch ms
 */
export function cancelPassed(deadline, now) {
  return Date.parse(deadline) <= now;
}

/** How close an order-by time must be before the sheet names it (MEH-4004). */
const ORDER_BY_WINDOW_HOURS = 24;

/**
 * The last moment to send a request for a slot: the slot start minus the
 * business's lead time, or its place's «מקבלים הזמנות עד» when that comes
 * first (MEH-4467). Then the slot leaves the menu
 * (backend/app/services/product_order_slots.py, order_cutoffs.py). Null when the
 * business states neither, or the moment is past or more than a day away — then there is
 * nothing to hurry for. MEH-4004.
 * @param {string} slotStart
 * @param {{ leadHours: number, now?: number, closesAt?: (string | null)[] }} opts
 *   `now` in epoch ms; `closesAt`: the cutoffs that hold for this slot
 * @returns {string | null}
 */
export function orderByDeadline(slotStart, { leadHours, now = Date.now(), closesAt = [] }) {
  const start = Date.parse(slotStart);
  if (Number.isNaN(start)) return null;
  // A cutoff later than the slot itself (Friday 12:00 for a Friday 10:00) closes nothing.
  const ends = closesAt.map((at) => Date.parse(at ?? "")).filter((at) => at < start);
  if (leadHours) ends.push(start - leadHours * HOUR_MS);
  if (ends.length === 0) return null;
  const by = Math.min(...ends);
  if (by <= now || by - now > ORDER_BY_WINDOW_HOURS * HOUR_MS) return null;
  return new Date(by).toISOString();
}

/**
 * The picks as order lines, in the order she added them.
 * @param {Record<string, number>} picks
 * @param {Record<string, string>} [notes] MEH-4073: her note per line key
 */
function itemsOf(picks, notes = {}) {
  // MEH-3617: a variant line carries its variant id. Never a price.
  return Object.entries(picks).map(([key, qty]) => {
    const { productId, variantId, optionIds } = splitKey(key);
    const note = (notes[key] ?? "").trim();
    return {
      product_id: productId,
      ...(variantId ? { variant_id: variantId } : {}),
      ...(optionIds.length ? { option_ids: optionIds } : {}), // MEH-4572
      qty,
      ...(note ? { note } : {}),
    };
  });
}

/**
 * @param {{ producerId: string, picks: Record<string, number>, fulfilment: Fulfilment, city: string, free?: import("@/lib/manual-free-lines").FreeLine[] }} f
 */
export function quoteBody({ producerId, picks, fulfilment, city, free }) {
  return {
    producer_id: producerId,
    items: itemsOf(picks),
    ...freeItemsBody(free), // MEH-4518: the owner's lines not on the menu
    fulfilment,
    ...(fulfilment === "delivery" ? { delivery_city: city } : {}),
  };
}

/**
 * «{label}, {city}» for a pickup point, the city left off when the label says it.
 * @param {{ label?: string | null, address?: string | null, city?: string | null }} point
 * @param {(city: string) => string} [cityLabel] MEH-4467: the town as the page shows it
 */
function pointText(point, cityLabel = String) {
  const city = (point.city ?? "").trim();
  if (point.label?.trim()) return pickupPointName(point, cityLabel);
  const name = (point.address || "").trim();
  if (!city || city === name) return cityLabel(name);
  return name ? `${name}, ${cityLabel(city)}` : cityLabel(city);
}

/**
 * MEH-4231: where she picks up when there is nothing to choose: the one point
 * the offered slots belong to, or, with no point at all, the business's
 * primary location (its city only for a home that hides the street, as the
 * public page shows it). Two points or more: null (she picks, pickupPlaces).
 * @param {MenuSlot[]} slots the pickup slots left after the cart and stock filters
 * @param {{ points: OrderMenu["pickup_points"] | undefined, locations: PlaceLocation[] | null | undefined, cityLabel?: (city: string) => string }} where
 *   points: the menu's pickup points · locations: producer.locations
 * @returns {string | null}
 */
export function onlyPickupPlace(slots, { points, locations, cityLabel }) {
  const used = new Set(slots.map((slot) => slot.location_id).filter(Boolean));
  if (used.size > 1) return null;
  if (used.size === 0) return homePlace(locations, cityLabel);
  const point = (points ?? []).find((one) => used.has(one.id));
  return point ? pointText(point, cityLabel) || null : null;
}

/** @typedef {{ label?: string | null, city?: string | null, is_primary?: boolean | null }} PlaceLocation */

/** The business's primary location (else its first) as one line, or null. @param {PlaceLocation[] | null | undefined} locations @param {(city: string) => string} [cityLabel] */
function homePlace(locations, cityLabel) {
  const all = locations ?? [];
  const home = all.find((loc) => loc?.is_primary) ?? all[0];
  return home ? pointText({ label: home.label, city: home.city }, cityLabel) || null : null;
}

/** MEH-4231: how many served cities the «no delivery here» note names before «ועוד». */
export const SERVED_CITIES_SHOWN = 8;

/**
 * MEH-4231: the cities the business delivers to (its delivery areas), each
 * once, in its order: what the sheet lists when her city is not served.
 * @param {{ city?: string | null }[] | null | undefined} areas producer.delivery_areas
 * @returns {string[]}
 */
export function servedCities(areas) {
  const out = /** @type {string[]} */ ([]);
  for (const area of areas ?? []) {
    const city = (area?.city ?? "").trim();
    if (city && !out.includes(city)) out.push(city);
  }
  return out;
}

/**
 * MEH-4191: the pickup points she chooses among — those that have one of the
 * offered slots, in the business's order. Fewer than two: no choice, [].
 * A pickup slot with no point cannot sit beside points: the server copies a
 * placeless window to every point (order_places.expand_to_points, MEH-4187).
 * @param {MenuSlot[]} slots the pickup slots left after the cart and stock filters
 * @param {OrderMenu["pickup_points"] | undefined} points
 * @param {(city: string) => string} [cityLabel] MEH-4467: the town as the page shows it
 * @returns {{ id: string, text: string }[]}
 */
export function pickupPlaces(slots, points, cityLabel) {
  const used = new Set(slots.map((slot) => slot.location_id).filter(Boolean));
  if (used.size < 2) return [];
  return (points ?? [])
    .filter((point) => used.has(point.id))
    .map((point) => ({ id: point.id, address: (point.address ?? "").trim(), text: pointText(point, cityLabel) }))
    // Two points that read the same are told apart by the street.
    .map((point, _at, all) => ({
      id: point.id,
      text: point.address && all.filter((other) => other.text === point.text).length > 1 ? `${point.text} (${point.address})` : point.text,
    }));
}

/** How many different products: two sizes of one are one. @param {Record<string, number>} picks */
export function productCount(picks) {
  return new Set(Object.keys(picks).map((key) => splitKey(key).productId)).size;
}

/**
 * The order request, without its idempotency key: lib/send-once.js adds one
 * that belongs to this content, so a retry after a lost answer is one order.
 * @param {{
 *   producerId: string, picks: Record<string, number>, fulfilment: Fulfilment,
 *   slotStart: string, name: string, phone: string, code: string,
 *   city: string, address: string, details?: string, note: string, ageDeclared: boolean,
 *   repeatWeekly?: boolean, lineNotes?: Record<string, string>,
 *   pickupLocationId?: string, free?: import("@/lib/manual-free-lines").FreeLine[], channel?: string | null,
 *   quote?: { total_agorot: number, takes_expected_total?: boolean | null } | null,
 *   gift?: import("@/lib/order-gift").GiftForm | null, runsOut?: import("@/components/public/OrderSheetRunsOut").RunsOut,
 *   handoverFrom?: string,
 * }} f
 */
export function orderBody(f) {
  const delivery = f.fulfilment !== "pickup"; // MEH-4293: a parcel needs the address too
  return {
    producer_id: f.producerId,
    items: itemsOf(f.picks, f.lineNotes), // MEH-4073
    ...freeItemsBody(f.free), // MEH-4518
    fulfilment: f.fulfilment,
    slot_start: f.slotStart,
    ...(f.handoverFrom ? { handover_from: f.handoverFrom } : {}), // the owner's own order only
    customer_name: f.name.trim(),
    phone: f.phone.trim(),
    // MEH-3680: no code for a buyer ordering to her own verified phone.
    ...(f.code.trim() ? { code: f.code.trim() } : {}),
    ...(delivery ? { delivery_city: f.city.trim(), delivery_address: fullAddress(f.address, f.details) } : {}),
    // MEH-4191: the point she picked, so two points open at one hour are not
    // one ambiguous slot on the server.
    ...(!delivery && f.pickupLocationId ? { pickup_location_id: f.pickupLocationId } : {}),
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
    age_declared: f.ageDeclared,
    // MEH-3933: «להזמין את זה שוב כל שבוע».
    ...(f.repeatWeekly ? { repeat_weekly: true } : {}),
    // MEH-4575: how she reached the business, when known (lib/order-channel.js).
    ...(f.channel ? { channel: f.channel } : {}),
    // MEH-3216: the sum she saw, so a price that changed since is refused. Only
    // to a server that said it takes it: an older one refuses unknown fields.
    ...(f.quote?.takes_expected_total ? { expected_total_agorot: f.quote.total_agorot } : {}),
    ...giftBody(f.gift), // MEH-4876
    // MEH-4875: sent only when it is not the default.
    ...(f.runsOut && f.runsOut !== "remove" && productCount(f.picks) > 1 ? { runs_out: f.runsOut } : {}),
  };
}

/**
 * MEH-3680: the same Israeli mobile in any notation (050-…, +972…, 972…).
 * Mirrors backend/app/utils/phone.py::canonical_il_msisdn; a number that does
 * not canonicalise matches nothing.
 * @param {string | null | undefined} a @param {string | null | undefined} b
 */
export function sameIlPhone(a, b) {
  // MEH-4465: the market's «mobile» rule, read through lib/phone.js.
  const x = nationalFor(a, "mobile");
  return x !== null && x === nationalFor(b, "mobile");
}

/**
 * @param {{ producerId: string, phone: string, locale?: string }} to `locale`: the code comes in the page's language
 * @param {Element | null} [host] where the robot check may show its tick box (MEH-4467)
 */
export async function askPhoneCode({ producerId, phone, locale }, host = null) {
  const [check] = await humanCheck("order_phone_code", host);
  await api.post("/product-orders/phone-code", { producer_id: producerId, phone: phone.trim() }, { ...check, ...buyerLocaleOptions(locale) });
}

/** @param {ReturnType<typeof quoteBody>} body */
export async function quoteOrder(body, manual = false, practice = false) {
  // MEH-4200: the business adding an order prices it on its own route,
  // which does not hold it to its own minimum.
  const { data } = manual
    ? await api.post("/producers/me/product-orders/manual/quote", body)
    // MEH-4882: a buyer's price, also while ordering is off.
    : practice ? await api.post("/producers/me/product-orders/practice/quote", body)
    : await api.post("/product-orders/quote", body);
  return QuoteOrderRouteProductOrdersQuotePostResponse.parse(data);
}

const ORDERS_TAB = "/producer/dashboard/orders";

/**
 * MEH-4200: the business adds an order it took by phone, WhatsApp or at the
 * stall. Returns the orders tab; the new order's id and status token go to
 * the tab in memory (lib/added-order.js), so it can offer the WhatsApp
 * message to the customer.
 * @param {ReturnType<typeof orderBody>} body
 */
export async function addOwnerOrder(body) {
  const { data } = await api.post("/producers/me/product-orders/manual", body);
  const added = SentOrder.parse(data);
  rememberAddedOrder({ id: added.id, token: added.status_token });
  return ORDERS_TAB;
}

/**
 * Sends the order and returns where its status page is: `/order/{id}#t=…`.
 * The token rides in the hash, so it never reaches a server log.
 * @param {ReturnType<typeof orderBody>} body
 * @param {string} [locale] the page's language, for her emails (MEH-4467)
 */
export async function sendOrder(body, locale) {
  const { data } = await api.post("/product-orders", body, buyerLocaleOptions(locale));
  const sent = SentOrder.parse(data);
  clearMyOrdersNavGate(); // MEH-3698: «ההזמנות שלי» now has something
  return `/order/${sent.id}#t=${encodeURIComponent(sent.status_token)}`;
}
