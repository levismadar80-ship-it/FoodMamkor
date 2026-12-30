// @ts-check
/**
 * Module:   parcel
 * Purpose:  A parcel the business sent («משלוח לכל הארץ», handed): it left, it
 *           did not arrive, so every screen says «יצאה לדרך» and none «נמסרה».
 * Touches:  PUT /producers/me/product-orders/{id}/tracking.
 * Does NOT: check a tracking number (the server does, and says what is wrong)
 *           or hold copy.
 * Related:  backend/app/services/product_order_parcel.py
 * History:  MEH-4467 (creation; Sapir 29/12/2026)
 */

import api from "@/lib/api";

/** The word of a parcel that left, under every status map that has one. */
export const PARCEL_LEFT = "parcel_left";

/** @param {{ fulfilment?: string | null }} order */
export const isParcel = (order) => order.fulfilment === "shipping";

/**
 * The status as a screen names it.
 * @param {{ status: string, fulfilment?: string | null }} order
 * @returns {string}
 */
export const statusWord = (order) => (order.status === "handed" && isParcel(order) ? PARCEL_LEFT : order.status);

/**
 * The number of a parcel that left; the business may not have one.
 * @param {{ status: string, fulfilment?: string | null, tracking_number?: string | null }} order
 */
export const trackingOf = (order) => (statusWord(order) === PARCEL_LEFT && order.tracking_number) || null;

/**
 * Add, correct or take off (null) the number of a parcel that left.
 * @param {string} orderId @param {string | null} number
 * @returns {Promise<any>} the updated order
 */
export async function saveTracking(orderId, number) {
  const { data } = await api.put(`/producers/me/product-orders/${orderId}/tracking`, { tracking_number: number });
  return data;
}
