// @ts-check
/**
 * Module:   buyer-order
 * Purpose:  The buyer's side of one on-site order: read it, cancel it, accept
 *           the business's proposed change, and decide which approved
 *           sentences the status page shows for each status.
 * Touches:  POST /product-orders/status · /status/cancel · /status/accept-change ·
 *           /status/report · /status/thank
 *           (the token goes in the body, never in a URL).
 * Does NOT: hold copy — `order_status.*` keys in messages; or format money
 *           and time — lib/product-orders.js owns those.
 * Related:  app/[locale]/order/[id]/OrderStatusClient.jsx,
 *           backend/app/routers/product_order_buyer.py
 * History:  MEH-3216 stage 5a (creation)
 */

import api from "@/lib/api";
import { PARCEL_LEFT, statusWord, trackingOf } from "@/lib/parcel"; // MEH-4467
import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import {
  AcceptProposedChangeProductOrdersStatusAcceptChangePostResponse,
  CancelOwnOrderProductOrdersStatusCancelPostResponse,
  ReadOrderStatusProductOrdersStatusPostResponse,
  ReportOwnOrderProductOrdersStatusReportPostResponse,
  ThankForOwnOrderProductOrdersStatusThankPostResponse,
} from "@/lib/generated/api.zod";
import { handoverOf, israelDay } from "@/lib/product-orders";
import SHARED from "@/lib/server-form-constants.json";
import { ORDER_ACCEPTED_STATUSES, ORDER_CLOSED_STATUSES } from "@/lib/server-lists";

// The server's BuyerRefIn: a token is 20..100 characters.
const TOKEN_MIN = SHARED.field_range.BuyerRefIn.token.min;
const TOKEN_MAX = SHARED.field_range.BuyerRefIn.token.max;

/**
 * The token from `#t=…`, or null. Read from the hash so it never reached a
 * server; anything that cannot be a token is ignored rather than sent.
 * @param {string} hash e.g. window.location.hash
 */
export function tokenFromHash(hash) {
  const value = new URLSearchParams(String(hash ?? "").replace(/^#/, "")).get("t");
  return value && value.length >= TOKEN_MIN && value.length <= TOKEN_MAX ? value : null;
}

/**
 * The body naming the order: the token when there is one, else the id (the
 * server accepts the id only from the logged-in buyer who owns it).
 * @param {string} orderId
 * @param {string | null} token
 */
export function buyerRef(orderId, token) {
  return token ? { token } : { order_id: orderId };
}

/** MEH-4122: whether the browser holds a login to try (lib/api.js reads the same key). */
export function hasSavedLogin() {
  try {
    return Boolean(localStorage.getItem("token"));
  } catch {
    // cannot read: no saved login, so the order form asks her to sign in
    return false;
  }
}

// A link that carries its token needs no login, so the request goes without
// the browser's saved one: a stale saved login answers 401 even when the link
// is good, and the page would read that as a wrong link (`_noAuth`, lib/api.js).
/** @param {{ token?: string }} ref */
export const authFor = (ref) => (ref.token ? /** @type {any} */ ({ _noAuth: true }) : undefined);

/** @param {object} ref */
export async function readStatus(ref) {
  const { data } = await api.post("/product-orders/status", ref, authFor(ref));
  return ReadOrderStatusProductOrdersStatusPostResponse.parse(data);
}

/** @param {object} ref */
export async function cancelOrder(ref) {
  const { data } = await api.post("/product-orders/status/cancel", ref, authFor(ref));
  return CancelOwnOrderProductOrdersStatusCancelPostResponse.parse(data);
}

/** @param {object} ref */
export async function acceptChange(ref) {
  const { data } = await api.post("/product-orders/status/accept-change", ref, authFor(ref));
  return AcceptProposedChangeProductOrdersStatusAcceptChangePostResponse.parse(data);
}

/**
 * MEH-3180: what happened with the order, in her words.
 * @param {object} ref
 * @param {string} answer one of the order's `answer_options`
 */
export async function reportOrder(ref, answer) {
  const { data } = await api.post("/product-orders/status/report", { ...ref, answer }, authFor(ref));
  return ReportOwnOrderProductOrdersStatusReportPostResponse.parse(data);
}

/** MEH-4867: a private thank-you to the business. @param {object} ref */
export async function thankBusiness(ref) {
  const { data } = await api.post("/product-orders/status/thank", ref, authFor(ref));
  return ThankForOwnOrderProductOrdersStatusThankPostResponse.parse(data);
}

/** The business can still change this order. A status this page does not know (a
 * tab from before it was added) is still running, as in «ההזמנות שלי» and on the
 * home page: «בוטלה» would be a guess (MEH-4821). @param {string} status */
export const isOpenOrder = (status) => !ORDER_CLOSED_STATUSES.includes(status);

// MEH-4119: the progress bar on the order page — four steps, the way Wolt
// and Domino's show an order. A change proposal is still the first step (the
// business has not agreed yet). An order that ended without a hand-over has
// no bar: its headline says how it ended.
export const PROGRESS_STEPS = ["sent", "confirmed", "ready", "handed"];
const PROGRESS_AT = { pending: 0, change_proposed: 0, confirmed: 1, ready: 2, handed: 3 };

/**
 * The steps this order passes: a delivery has no «מוכנה» (the business goes
 * straight from «אושרה» to «נמסרה», OrderActions.jsx), so its bar has three.
 * @param {string | undefined} fulfilment
 */
export function progressSteps(fulfilment) {
  // MEH-4293: a parcel («shipping») skips «מוכנה» too.
  return fulfilment === "delivery" || fulfilment === "shipping" ? PROGRESS_STEPS.filter((key) => key !== "ready") : PROGRESS_STEPS;
}

/** The step the order is on (0–3), or null when it has no bar. */
export function progressStep(/** @type {string} */ status) {
  return Object.hasOwn(PROGRESS_AT, status) ? PROGRESS_AT[/** @type {keyof typeof PROGRESS_AT} */ (status)] : null;
}

/** The one headline for this order's status. @param {any} order */
function headlineOf(order) {
  if (order.lapsed_proposal) return "expired_proposal";
  const headline = {
    pending: "sent",
    change_proposed: "proposal",
    confirmed: "confirmed",
    ready: "ready",
    declined: "declined",
    cancelled: "cancelled",
    expired: "expired",
    // MEH-3976: not «בוטלה»; she was marked as not coming. When she can answer
    // on this page (MEH-3180) it does not send her to the business.
    no_show: order.answer_options?.length && order.fulfilment !== "delivery" ? "no_show_ask" : "no_show",
    handed: "handed",
    [PARCEL_LEFT]: PARCEL_LEFT, // MEH-4467: it left, nobody knows it arrived
  }[statusWord(order)] ?? "title"; // «ההזמנה שלכם»: true of every order
  if (order.cancelled_by_business && headline === "cancelled") return "cancelled_by_business";
  // MEH-4389: a custom request waits for a price, not for a yes.
  if (order.is_custom && headline === "sent") return "sent_custom";
  return headline === "ready" && order.fulfilment !== "pickup" ? "confirmed" : headline;
}

/**
 * MEH-3593: «כדאי לבדוק שכל מה שהזמנתם נמצא», for the hand-over still ahead.
 * Pickup: once the order is ready. A delivery has no «מוכנה» (the server
 * refuses it, product_order_state.py), so it shows on its day, not from the
 * yes, days ahead (Sapir 31/12/2026). A parcel's day is when it leaves, so it
 * shows from that day on. Not once her time passed and the page asks whether
 * she got it, nor when she can't come.
 * @param {any} order
 * @param {Date} now
 */
function checkLine(order, now) {
  if (order.cant_come || order.answer_options?.length) return null;
  if (order.fulfilment === "pickup") return order.status === "ready" ? "check_pickup" : null;
  const { start } = handoverOf(order);
  if (!start || !ORDER_ACCEPTED_STATUSES.includes(order.status)) return null;
  const day = israelDay(start);
  const today = israelDay(now.toISOString());
  return today === day || (order.fulfilment === "shipping" && today > day) ? "check_delivery" : null;
}

/**
 * What the page says for this order, as message keys under `order_status`.
 * One headline per status; `when` = the confirmed hand-over line; `code` =
 * the pickup code block; `cancel` = the cancel button, or `too_late` when
 * the order is still open but past the cutoff; `tracking` = a parcel's number.
 * @param {any} order
 * @param {Date} [now] a component passes useNow(), so the page turns with the day
 */
export function statusView(order, now = new Date()) {
  const open = isOpenOrder(order.status);
  const committed = ORDER_ACCEPTED_STATUSES.includes(order.status);
  let cancel = null;
  if (open) cancel = order.can_cancel ? "cancel" : "too_late";
  return {
    headline: headlineOf(order),
    tracking: trackingOf(order), // MEH-4467
    waiting: order.status === "pending",
    when: committed ? `when_${order.fulfilment === "pickup" ? "pickup" : order.fulfilment}` : null, // MEH-4293: when_shipping
    // MEH-3960: while she waits, the time she asked for (not yet agreed, so
    // no address and no calendar button).
    requested: order.status === "pending" ? `requested_${order.fulfilment === "pickup" ? "pickup" : order.fulfilment}` : null,
    // MEH-4231: and where she asked for it: the pickup point she chose (or the
    // business's only one, as the order keeps it, with its street only when
    // the point is public to the street), or the city of her delivery. The
    // business's primary address still waits for the yes, as before.
    requestedWhere: order.status === "pending" ? ((order.fulfilment !== "pickup" ? order.delivery_city : placeOnce(order.place_label)) || null) : null,
    code: committed && Boolean(order.pickup_code),
    check: checkLine(order, now),
    proposal: order.status === "change_proposed" && Boolean(order.proposal),
    // A proposal shows its own total; a second, older one beside it would
    // leave her guessing which to pay.
    // MEH-4389: a custom request has no amount until she accepts a price.
    toPay: ((open && order.status !== "change_proposed") || order.status === "handed") && !(order.is_custom && order.status === "pending"),
    cancel,
  };
}
