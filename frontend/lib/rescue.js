// @ts-check
/**
 * Module:   rescue
 * Purpose:  The one place the rescue-bags pilot's flag, its fetches and its
 *           unit formatting live, so no component re-derives any of them.
 * Does NOT: render anything, and does NOT hold copy — every user-visible
 *           string is a `rescue.*` key in messages/he.json.
 * Related:  lib/generated/api.zod.js (the response schemas, generated from
 *           backend/openapi.json in MEH-2646 — never hand-written here),
 *           backend/app/routers/rescue.py (the endpoints)
 * History:  MEH-2648 (creation, chunk 4/4 of the rescue-bags pilot MEH-2643)
 */

import api from "@/lib/api";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache"; // MEH-3698
import { createOnce } from "@/lib/create-once";
import { eventWhen } from "@/lib/event-when";
import { israelToday } from "@/lib/israel-date";
import {
  CancelOrderRescueOrdersOrderIdCancelPostResponse,
  CreateOrderRescueOrdersPostResponse,
  CreateReviewRescueOrdersOrderIdReviewPostResponse,
  GetOfferRescueOffersOfferIdGetResponse,
  ListMyReservationsRescueOrdersMineGetResponse,
  ListOffersRescueOffersGetResponse,
} from "@/lib/generated/api.zod";
import { answerLost } from "@/lib/send-once";
import SHARED from "@/lib/server-constants.json";
import { MARKET, MARKET_TIME_ZONE } from "@/lib/site-region";  // MEH-4444
import { dateTimeFormat } from "@/lib/intl-cache";
import { sumDigits } from "@/lib/utils";

/**
 * Whether the pilot is on for this build.
 *
 * `NEXT_PUBLIC_*` is inlined by Next at BUILD time, so this is a constant in
 * the bundle rather than a runtime lookup — which is why flipping the flag
 * needs a redeploy, not a restart. The backend has its own
 * `RESCUE_BAGS_ENABLED`; both are set together or the UI offers a bag the API
 * refuses with a 404.
 *
 * The comparison is against the string "true" on purpose: every value in
 * An env value is a string, so a bare truthiness check treats "false" as on.
 */
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const HTTP_CONFLICT = 409;
const HTTP_UNPROCESSABLE = 422;

/** Bags in one offer: RESCUE_MAX_QTY_PER_OFFER in backend/app/models/rescue.py. */
export const RESCUE_MAX_QTY = SHARED.rescue_max_qty_per_offer;

// Days a business may skip ahead (SKIP_DAYS_AHEAD in schemas/rescue_schedule.py).
export const RESCUE_SKIP_DAYS_AHEAD = SHARED.rescue_skip_days_ahead;
/** Minutes before pickup_start that free cancellation ends, and the
 *  `rescue.dashboard.field.cancel_*` key. Shared by the one-off publish form
 *  and the weekly routine (MEH-3703). */
export const RESCUE_CANCEL_CUTOFFS = /** @type {const} */ ([
  [30, "half_hour"],
  [60, "hour"],
  [120, "two_hours"],
  // MEH-4023: up to 12 hours, MAX_CANCEL_MINUTES in backend/app/schemas/rescue_schedule.py.
  [180, "three_hours"],
  [360, "six_hours"],
  [720, "twelve_hours"],
]);

export function rescueBagsEnabled() {
  return process.env.NEXT_PUBLIC_RESCUE_BAGS_ENABLED === "true";
}

/**
 * The business's bag today as the map shows it (MEH-3824): the server's
 * `rescue_today` off the producer list, or null while the pilot is off here.
 * Both halves of the switch, like every other rescue surface: the API leaves
 * the field empty while RESCUE_BAGS_ENABLED is off, and the client hides it
 * while NEXT_PUBLIC_RESCUE_BAGS_ENABLED is, so neither can point at a bag page
 * the other half would 404.
 *
 * @param {{ rescue_today?: object|null }|null|undefined} producer
 */
export function rescueToday(producer) {
  if (!rescueBagsEnabled()) return null;
  const bag = producer?.rescue_today;
  return bag && typeof bag.offer_id === "string" && bag.offer_id ? bag : null;
}

/**
 * Where a business can pass on bags nobody collected (MEH-2702).
 *
 * One link per town, for towns that have a local food-rescue group. The
 * 05/11/2026 scan of Wave 1 (Zichron, Binyamina, Pardes Hanna, Hadera, Hof
 * HaCarmel) found none, so the map starts empty and every town falls back to
 * the national Facebook group. Adding a town = one line here, keyed by the
 * pickup point's `city` exactly as the API returns it.
 */
export const RESCUE_LEFTOVER_GROUP_NATIONAL = "https://www.facebook.com/groups/freefood/";
const RESCUE_LEFTOVER_GROUPS = Object.freeze({});

export function leftoverGroupUrl(city, groups = RESCUE_LEFTOVER_GROUPS) {
  const key = typeof city === "string" ? city.trim() : "";
  // Own keys only: a town named "constructor" must not resolve to Object.prototype.
  return (key && Object.hasOwn(groups, key) && groups[key]) || RESCUE_LEFTOVER_GROUP_NATIONAL;
}

/**
 * MEH-3702: a bag is for today or for tomorrow on the Israel clock (the API
 * lists no other day). "tomorrow" only when the date is exactly the next
 * Israel day; anything else, including a missing date, reads as "today", so
 * a row from an older API never gains a wrong «מחר». REUSES:
 * lib/event-when.js `eventWhen` (the same Israel-day arithmetic).
 *
 * @param {string|null|undefined} date `YYYY-MM-DD`
 * @param {string} [today] `YYYY-MM-DD`, injectable for tests
 * @returns {"today"|"tomorrow"}
 */
export function bagDay(date, today = israelToday()) {
  if (typeof date !== "string" || !today) return "today";
  return eventWhen(date, today) === "tomorrow" ? "tomorrow" : "today";
}

/**
 * MEH-4118: a bag of an earlier day, whose pickup is over. Its page opens only
 * for the buyer who reserved it. A pickup still running past midnight is not
 * past. @param {any} offer @param {string} today @param {Date} now
 */
export const isPastBag = (offer, today, now) => offer.date < today && new Date(offer.pickup_end) <= now;

/**
 * The window and bags a routine puts up on a weekday: that weekday's own
 * `day_hours` row, or the routine's line (mirrors `plan_for` in
 * backend/app/schemas/rescue_schedule.py).
 * @param {{ pickup_start: string, pickup_end: string, qty: number, day_hours?: { weekday: number, pickup_start: string, pickup_end: string, qty: number }[] }} schedule
 * @param {number} bit the weekday's mask bit (Sunday 1 … Saturday 64)
 */
export function routinePlan(schedule, bit) {
  const own = (schedule.day_hours || []).find((d) => d.weekday === bit);
  const src = own || schedule;
  return { pickup_start: src.pickup_start, pickup_end: src.pickup_end, qty: src.qty };
}

/** Walking minutes, the way the spec defines them: haversine × 1.3 at 5 km/h. */
export function walkingMinutes(distanceKm) {
  if (typeof distanceKm !== "number" || !Number.isFinite(distanceKm)) return null;
  return Math.max(1, Math.round(((distanceKm * 1.3) / 5) * 60));
}

/**
 * The "worth": the business's own LOW estimate, and only when
 * it is above the price — never a made-up discount. A bag's is said in words,
 * an item's regular price is struck (RescueRowPrice.jsx, MEH-4467). MEH-3586: one copy for
 * BagRow, RescueSection and the bag page (each carried its own).
 *
 * @param {{ value_min_agorot?: number|null, price_agorot?: number }|null|undefined} offer
 * @returns {number|null}
 */
export function worthAgorot(offer) {
  const v = offer?.value_min_agorot;
  if (typeof v !== "number" || typeof offer?.price_agorot !== "number") return null;
  return v > offer.price_agorot ? v : null;
}

/** Agorot → the sum as people read it: «25.50», «1,240» (MEH-3816: it was rounded, so a 25.50 bag said 26). */
export function shekels(agorot) {
  if (typeof agorot !== "number" || !Number.isFinite(agorot)) return null;
  return sumDigits(agorot / 100);
}

/**
 * HH:MM in Asia/Jerusalem.
 *
 * NOT `toLocaleTimeString` with no zone: the browser's zone is the visitor's,
 * and a pickup window is a fact about a shop in Israel. `lib/order-window-status.js`
 * owns the same primitive for store hours (israel-clock-guard, MEH-1988) —
 * this formats an instant rather than deriving "open now", so it reads the
 * zone directly instead of reaching into that module's day logic.
 */
export function israelTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return dateTimeFormat(MARKET.locale, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    // guard-ok: formats one instant as HH:MM; derives no "today" or "open now".
    timeZone: MARKET_TIME_ZONE,
  }).format(d);
}

/**
 * The two ends of a bag's pickup window, for the {from}–{until} of a message
 * or a line. Marked as ONE left-to-right run (LRI … PDI): without it «17:00–19:00»
 * is drawn «19:00–17:00» inside Hebrew text. null when an end is missing.
 * @param {{ pickup_start?: string | null, pickup_end?: string | null } | null | undefined} row
 * @returns {{ from: string, until: string } | null}
 */
export function pickupEnds(row) {
  const from = israelTime(row?.pickup_start);
  const until = israelTime(row?.pickup_end);
  return from && until ? { from: `\u2066${from}`, until: `${until}\u2069` } : null;
}

/**
 * «18:00–20:00» as one piece of text.
 * @param {Parameters<typeof pickupEnds>[0]} row
 */
export function pickupWindow(row) {
  const ends = pickupEnds(row);
  return ends ? `${ends.from}–${ends.until}` : "";
}

/**
 * The free-cancel deadline as the screen says it: «18:30» when it is today,
 * «מחר ב-18:30» when it falls on the next Israel day (MEH-3702 — a bag for
 * tomorrow usually has its deadline tomorrow, and a bare time reads as today).
 *
 * @param {string|null|undefined} iso the `cancel_until` instant
 * @param {(key: string, values?: object) => string} t next-intl `rescue` translator
 * @param {string} [today] the Israel day the screen draws with: useIsraelToday() in a
 *   component, so hydration uses the server's day (MEH-3861)
 * @returns {string|null}
 */
export function rescueCancelText(iso, t, today = israelToday()) {
  const time = israelTime(iso);
  if (!time || !iso) return time;
  const day = bagDay(israelToday(new Date(iso)), today);
  return day === "tomorrow" ? t("row.cancel_at_tomorrow", { time }) : time;
}

/**
 * Thrown when the server answered but the payload did not match the schema.
 *
 * It exists so a schema drift cannot masquerade as "no bags today". Returning
 * [] on a parse failure — which this module did first — renders the same empty
 * shelf as a genuinely quiet evening, with nothing in any log: the caller can
 * never tell the two apart, and neither can anyone reading a bug report.
 */
export class RescueShapeError extends Error {
  constructor(issues) {
    super("rescue:unparsable-offers");
    this.name = "RescueShapeError";
    this.issues = issues;
  }
}

/** Whether an answer of GET /rescue/offers has the shape the list draws. @param {unknown} json */
export const areOffers = (json) => ListOffersRescueOffersGetResponse.safeParse(json).success;

/**
 * Today's bags.
 *
 * A 404 IS an ordinary answer here and comes back as []: the backend 404s
 * every rescue route while its own flag is off, and the home page must not
 * show an error for a feature that is simply not on yet. Anything else —
 * network, 5xx, or a payload that fails the schema — throws, so the caller
 * shows its own failure state instead of an empty list.
 *
 * @param {{ city?: string, lat?: number, lng?: number, producerId?: string }} [where]
 */
export async function fetchOffers({ city, lat, lng, producerId } = {}) {
  const params = {};
  if (city) params.city = city;
  if (producerId) params.producer_id = producerId;
  if (typeof lat === "number" && typeof lng === "number") {
    params.lat = lat;
    params.lng = lng;
  }
  let res;
  try {
    res = await api.get("/rescue/offers", { params });
  } catch (err) {
    // The pilot being off server-side is not a fault to report.
    if (err?.response?.status === HTTP_NOT_FOUND) return [];
    throw err;
  }
  // Rule 19: validate before consuming. The schema is generated from the
  // backend's own OpenAPI, so it cannot drift from the server by hand.
  const parsed = ListOffersRescueOffersGetResponse.safeParse(res.data);
  if (!parsed.success) throw new RescueShapeError(parsed.error.issues);
  return parsed.data;
}

/** One business's bags of today and tomorrow. @param {string} producerId */
export const fetchBusinessOffers = (producerId) => fetchOffers({ producerId });

/**
 * One of today's bags, for its own page (MEH-3586). `null` = not found (a
 * missing id, another day's bag, or the pilot off — the backend answers 404
 * for all three, and 422 for an id that is not a UUID). Anything else throws,
 * so the page shows «couldn't load» rather than «no such bag».
 *
 * @param {string} offerId
 */
export async function fetchOffer(offerId) {
  let res;
  try {
    res = await api.get(`/rescue/offers/${encodeURIComponent(offerId)}`);
  } catch (err) {
    const status = err?.response?.status;
    if (status === HTTP_NOT_FOUND || status === HTTP_UNPROCESSABLE) return null;
    throw err;
  }
  const parsed = GetOfferRescueOffersOfferIdGetResponse.safeParse(res.data);
  if (!parsed.success) throw new RescueShapeError(parsed.error.issues);
  return parsed.data;
}

/** Reserve. Throws the axios error so the caller can map status → copy. */
export async function reserveBag({ offerId, qty = 1 }) {
  const res = await createOnce("bag", { offer_id: offerId, qty }, (once) =>
    api.post("/rescue/orders", { offer_id: offerId, qty }, once),
  );
  // MEH-3698: reserved, so «ההזמנות שלי» has something — whatever the parse says.
  clearMyOrdersNavGate();
  const parsed = CreateOrderRescueOrdersPostResponse.safeParse(res.data);
  if (!parsed.success) throw new Error("rescue:unparsable-order");
  return parsed.data;
}

/**
 * The signed-in buyer's own reservations on today's bags (MEH-2680).
 *
 * The confirmation used to live only in component state, so a reload lost the
 * pickup code and the review never appeared. The business page reads this
 * back on mount. Call it only with a signed-in user: a guest's 401 would go
 * through the refresh interceptor and end in the "session expired" toast. A
 * 404 (flag off) is an ordinary [] like `fetchOffers`.
 */
export async function fetchMyOrders() {
  let res;
  try {
    res = await api.get("/rescue/orders/mine");
  } catch (err) {
    if (err?.response?.status === HTTP_NOT_FOUND) return [];
    throw err;
  }
  const parsed = ListMyReservationsRescueOrdersMineGetResponse.safeParse(res.data);
  if (!parsed.success) throw new RescueShapeError(parsed.error.issues);
  return parsed.data;
}

export async function cancelOrder(orderId) {
  const res = await api.post(`/rescue/orders/${orderId}/cancel`);
  const parsed = CancelOrderRescueOrdersOrderIdCancelPostResponse.safeParse(res.data);
  if (!parsed.success) throw new Error("rescue:unparsable-order");
  return parsed.data;
}

export async function submitReview(orderId, body) {
  const res = await api.post(`/rescue/orders/${orderId}/review`, body);
  const parsed = CreateReviewRescueOrdersOrderIdReviewPostResponse.safeParse(res.data);
  if (!parsed.success) throw new Error("rescue:unparsable-review");
  return parsed.data;
}

/**
 * Maps a failed reserve to a copy key.
 *
 * Every branch here is a status the backend actually returns
 * (routers/rescue.py): 422 is the two-no-shows block, 409 covers sold out /
 * the two-bag cap / an inactive offer, 401 is a guest, 404 is the flag being
 * off server-side. Anything else falls through to the generic key rather than
 * inventing a diagnosis.
 */
export function reserveErrorKey(error) {
  const status = error?.response?.status;
  const detail = error?.response?.data?.detail;
  if (answerLost(error?.response)) return "errors.no_answer";
  if (status === HTTP_UNAUTHORIZED) return "errors.sign_in";
  if (status === HTTP_NOT_FOUND) return "errors.gone";
  if (status === HTTP_UNPROCESSABLE) return "errors.blocked";
  if (status === HTTP_CONFLICT) {
    // MEH-1943: the code once the backend sends `{code, message, params}`;
    // the Hebrew cue stays for the string shape until then.
    if (
      detail?.code === "rescue_max_two_bags" ||
      (typeof detail === "string" && detail.includes("שני סלים"))
    ) {
      return "errors.max_two";
    }
    if (detail?.code === "rescue_too_many_reservations") return "errors.too_many";
    return "errors.sold_out";
  }
  return "errors.generic";
}

/**
 * MEH-2737 — the message for a refused cancel. The API answers 409 when the
 * free-cancel cutoff passed between the page loading and the tap; that gets
 * its own line, because «משהו נתקע» would send the buyer to tap again on
 * something that cannot work. Decided by the clock against the order's own
 * `cancel_until`, not by matching the server's Hebrew detail (the literal
 * ratchet keeps Hebrew copy out of code).
 */
export function cancelErrorKey(error, cancelUntil, now = new Date()) {
  const status = error?.response?.status;
  if (status === HTTP_CONFLICT && cancelUntil && new Date(cancelUntil) <= now) {
    return "errors.cancel_too_late";
  }
  return "errors.generic";
}
