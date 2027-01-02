// @ts-check
/**
 * Module:   order-ask-change
 * Purpose:  A buyer's request to move an approved order: what this order can
 *           ask for, the two buyer calls and the business's answer, and the
 *           time a request names as one line.
 * Touches:  POST /product-orders/status/change-options · /status/ask-change ·
 *           /producers/me/product-orders/{id}/change-request/answer.
 * Does NOT: decide which times are open or whether she may ask: the server
 *           does (`can_ask_change`, product_order_moved.py).
 * Related:  app/[locale]/order/[id]/OrderAskChange.jsx,
 *           components/dashboard/orders/OrderChangeRequest.jsx
 * History:  MEH-4467 (creation; Sapir 29/12/2026)
 */

import api from "@/lib/api";
import { authFor } from "@/lib/buyer-order";
import {
  AskToChangeOwnOrderProductOrdersStatusAskChangePostResponse,
  OwnChangeOptionsProductOrdersStatusChangeOptionsPostResponse,
} from "@/lib/generated/api.zod";
import { hoursText } from "@/lib/order-late";
import { dayLabel } from "@/lib/product-orders";

/**
 * As product_order_moved.may_move_day / may_move_address: a parcel's day is the
 * business's, a custom request was priced for its day, and a pickup has no address.
 * @param {any} order
 */
export const askableParts = (order) => ({
  time: order.fulfilment !== "shipping" && !order.is_custom,
  address: order.fulfilment !== "pickup",
});

/** @param {object} ref what names the order to the server */
export async function changeOptions(ref) {
  const { data } = await api.post("/product-orders/status/change-options", ref, authFor(ref));
  return OwnChangeOptionsProductOrdersStatusChangeOptionsPostResponse.parse(data);
}

/** @param {object} ref @param {object} body */
export async function askChange(ref, body) {
  const { data } = await api.post("/product-orders/status/ask-change", { ...ref, ...body }, authFor(ref));
  return AskToChangeOwnOrderProductOrdersStatusAskChangePostResponse.parse(data);
}

/**
 * @param {any} order the order whose request it is
 * @param {boolean} accept
 * @returns {Promise<any>} the updated order
 */
export async function answerChange(order, accept) {
  const { data } = await api.post(`/producers/me/product-orders/${order.id}/change-request/answer`, {
    accept,
    asked_at: order.change_request.asked_at,
  });
  return data;
}

/**
 * «יום ה׳, 2.1, 10:00–11:00»; a day order whose hour is not agreed yet: the day.
 * @param {any} order @param {any} asked @param {string} locale
 */
export function requestedTime(order, asked, locale) {
  if (!asked?.slot_start) return null;
  const day = dayLabel(asked.slot_start, locale);
  if (order.time_coordinated && !order.handover_start) return day;
  return `${day}, ${hoursText({ start: asked.slot_start, end: asked.slot_end })}`;
}
