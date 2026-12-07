// @ts-check
/**
 * Module:   custom-request
 * Purpose:  What the custom request form needs that is not a screen: the
 *           days she may pick, the request body, and the send call.
 * Touches:  POST /product-orders/custom (MEH-4390).
 * Does NOT: check the day against closed days or the business's rest day: the
 *           route does, and its 409 reads in her words (lib/errors.js).
 * Related:  components/public/CustomRequestSheet.jsx (the form),
 *           components/public/CustomRequestRow.jsx (the way in),
 *           backend/app/services/product_order_custom.py
 * History:  MEH-4389 step 2ד (creation).
 */

import { z } from "zod";

import api from "@/lib/api";
import { israelToday } from "@/lib/israel-date";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache";
import serverConstants from "@/lib/server-constants.json";

/** The route's own bounds, read from the backend (scripts/shared_constants.py). */
const CUSTOM_MAX_DAYS_AHEAD = serverConstants.custom_request_max_days_ahead;
export const CUSTOM_MAX_GUESTS = serverConstants.custom_request_max_guests;

const SentRequest = z.object({ id: z.uuid(), status_token: z.string().min(20) });

/**
 * `YYYY-MM-DD` plus `days` calendar days. Noon UTC, so no clock change moves
 * the date.
 * @param {string} iso
 * @param {number} days
 */
export function addDays(iso, days) {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10); // guard-ok: date arithmetic on an Israel day pinned to noon UTC, not "today"
}

/**
 * The first and last day she may ask for, on the Israel calendar.
 * @param {number} leadDays the business's «at least N days ahead»
 * @param {Date} [now]
 */
export function customDayBounds(leadDays, now = new Date()) {
  const today = israelToday(now);
  return { min: addDays(today, leadDays), max: addDays(today, CUSTOM_MAX_DAYS_AHEAD) };
}

/**
 * @param {{
 *   producerId: string, day: string, guests: string | number, text: string,
 *   imageUrl?: string, fulfilment: "pickup" | "delivery", name: string,
 *   phone: string, code?: string, city?: string, address?: string, key: string,
 * }} form
 */
export function customRequestBody(form) {
  const delivery = form.fulfilment === "delivery";
  return {
    producer_id: form.producerId,
    day: form.day,
    guests: Number(form.guests),
    text: form.text.trim(),
    image_url: form.imageUrl || null,
    fulfilment: form.fulfilment,
    customer_name: form.name.trim(),
    phone: form.phone.trim(),
    code: form.code ? form.code : null,
    delivery_city: delivery ? (form.city ?? "").trim() || null : null,
    delivery_address: delivery ? (form.address ?? "").trim() || null : null,
    idempotency_key: form.key,
  };
}

/**
 * Send it; resolves to the status page's path, as an order does.
 * @param {ReturnType<typeof customRequestBody>} body
 */
export async function sendCustomRequest(body) {
  const { data } = await api.post("/product-orders/custom", body);
  const sent = SentRequest.parse(data);
  clearMyOrdersNavGate();
  return `/order/${sent.id}#t=${encodeURIComponent(sent.status_token)}`;
}
