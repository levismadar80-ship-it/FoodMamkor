// @ts-check
/**
 * Module:   order-destinations
 * Purpose:  The owner's extra order addresses (ADR-045): the API calls behind
 *           «לשלוח הזמנות גם למישהו נוסף», each response parsed, and the
 *           status a row shows.
 * Touches:  GET/POST/PATCH/DELETE /producers/me/order-destinations,
 *           POST /producers/me/order-destinations/{id}/send-code,
 *           POST /producers/me/order-destinations/{id}/sample.
 * Does NOT: send anything itself (the backend sends the confirm email; the
 *           owner forwards the WhatsApp link from her own phone).
 * Related:  components/dashboard/orders/OrderDestinationsCard.jsx,
 *           backend/app/routers/producer_me_order_destinations.py
 * History:  MEH-4432 (creation, 08/12/2026)
 */

import api from "@/lib/api";
import {
  ChangeMyOrderDestinationProducersMeOrderDestinationsDestinationIdPatchResponse,
  AddMyOrderDestinationProducersMeOrderDestinationsPostResponse,
  ListMyOrderDestinationsProducersMeOrderDestinationsGetResponse,
  ResendMyOrderDestinationCodeProducersMeOrderDestinationsDestinationIdSendCodePostResponse,
  SendMyOrderDestinationSampleProducersMeOrderDestinationsDestinationIdSamplePostResponse,
} from "@/lib/generated/api.zod";

/** `step` of an address that is told only of an order the business did not answer. */
export const BACKUP_STEP = 2;

/**
 * @typedef {{ id: string, channel: string, address: string, label?: string | null, step?: number,
 *   orders_scope?: string, pickup_location_id?: string | null, verified_at?: string | null, paused_at?: string | null, pause_reason?: string | null }} OrderDestination
 * @typedef {{ destination: OrderDestination, verify_code?: string | null,
 *   verify_link?: string | null, email_sent?: boolean }} DestinationStarted
 */

/** @returns {Promise<OrderDestination[]>} */
export async function loadDestinations() {
  const { data } = await api.get("/producers/me/order-destinations");
  return ListMyOrderDestinationsProducersMeOrderDestinationsGetResponse.parse(data);
}

/**
 * Everything but the two typed fields goes as it is: which orders (lib/order-scope.js `scopeBody`) and when (`step`).
 * @param {{ channel: "whatsapp" | "email", address: string, label: string, step?: number, orders_scope?: string, pickup_location_id?: string }} input
 * @returns {Promise<DestinationStarted>}
 */
export async function addDestination({ address, label, ...rest }) {
  const body = { ...rest, address: address.trim(), label: label.trim() || null };
  const { data } = await api.post("/producers/me/order-destinations", body);
  return AddMyOrderDestinationProducersMeOrderDestinationsPostResponse.parse(data);
}

/**
 * Which orders this address gets from now on, or when; what is left out stays, and it need not confirm again.
 * @param {string} id @param {{ orders_scope?: string, pickup_location_id?: string, step?: number }} change
 * @returns {Promise<OrderDestination>}
 */
export async function changeDestination(id, change) {
  const { data } = await api.patch(`/producers/me/order-destinations/${id}`, change);
  return ChangeMyOrderDestinationProducersMeOrderDestinationsDestinationIdPatchResponse.parse(data);
}

/** @param {string} id @returns {Promise<DestinationStarted>} */
export async function resendDestination(id) {
  const { data } = await api.post(`/producers/me/order-destinations/${id}/send-code`);
  return ResendMyOrderDestinationCodeProducersMeOrderDestinationsDestinationIdSendCodePostResponse.parse(data);
}

/**
 * One sample order to a confirmed address, so the owner sees what arrives.
 * @param {string} id
 * @returns {Promise<boolean>} whether it went out
 */
export async function sendSampleOrder(id) {
  const { data } = await api.post(`/producers/me/order-destinations/${id}/sample`);
  return SendMyOrderDestinationSampleProducersMeOrderDestinationsDestinationIdSamplePostResponse.parse(data).sent;
}

/** @param {string} id */
export async function removeDestination(id) {
  await api.delete(`/producers/me/order-destinations/${id}`);
}

/**
 * What a row says about itself. A stop request outranks a pause for failures
 * (it is final); a confirmed, unpaused address is live.
 * @param {OrderDestination} d
 * @returns {"opted_out" | "failing" | "live" | "waiting"}
 */
export function destinationStatus(d) {
  if (d.pause_reason === "opted_out") return "opted_out";
  if (d.paused_at) return "failing";
  return d.verified_at ? "live" : "waiting";
}
