// @ts-check
/**
 * Module:   order-handover
 * Purpose:  MEH-4232 — the link to one list of orders (one day, one pickup
 *           place or delivery zone): the owner reads whether one is live,
 *           makes it and stops it; whoever holds it reads the list.
 * Touches:  GET / POST / DELETE /producers/me/orders/handover-link ·
 *           POST /product-orders/handover-list (the token goes in the body).
 * Does NOT: keep the link (it exists only in the answer that made it) or
 *           decide what the holder may see (backend services/order_handover.py).
 * Related:  components/dashboard/orders/HandoverLinkCard.jsx,
 *           app/[locale]/order/handover/HandoverListClient.jsx
 * History:  MEH-4232 (creation, 22/12/2026)
 */

import api from "@/lib/api";
import {
  CreateHandoverLinkProducersMeOrdersHandoverLinkPostResponse,
  GetHandoverLinkStateProducersMeOrdersHandoverLinkGetResponse,
  ReadHandoverListProductOrdersHandoverListPostResponse,
} from "@/lib/generated/api.zod";

const PATH = "/producers/me/orders/handover-link";

/** @typedef {{ day: string, fulfilment: "pickup" | "delivery", place: string }} HandoverList */

/**
 * The list a filtered day sheet shows, or null when it is not one list.
 * @param {string} day "YYYY-MM-DD"
 * @param {import("@/lib/order-day").DayPlace} scope
 * @returns {HandoverList | null}
 */
export function handoverListOf(day, scope) {
  if (scope.kind === "point") return { day, fulfilment: "pickup", place: scope.label };
  if (scope.kind === "zone") return { day, fulfilment: "delivery", place: scope.label };
  if (scope.kind === "scope") return { day, fulfilment: scope.key === "pickup-unlabelled" ? "pickup" : "delivery", place: "" };
  return null;
}

/** @param {HandoverList} list */
export async function loadHandoverLink(list) {
  const { data } = await api.get(PATH, { params: list });
  return GetHandoverLinkStateProducersMeOrdersHandoverLinkGetResponse.parse(data);
}

/** @param {HandoverList} list  the new link; the old one stops working */
export async function createHandoverLink(list) {
  const { data } = await api.post(PATH, list);
  return CreateHandoverLinkProducersMeOrdersHandoverLinkPostResponse.parse(data);
}

/** @param {HandoverList} list */
export async function deleteHandoverLink(list) {
  await api.delete(PATH, { params: list });
}

/** The list behind a link. `_noAuth`: the token is the key, as on the buyer's
 * order link (lib/buyer-order.js), so a stale saved login cannot refuse it.
 * @param {string} token */
export async function readHandoverList(token) {
  const { data } = await api.post("/product-orders/handover-list", { token }, /** @type {any} */ ({ _noAuth: true }));
  return ReadHandoverListProductOrdersHandoverListPostResponse.parse(data);
}
