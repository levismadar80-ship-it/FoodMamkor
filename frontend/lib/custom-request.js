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
import { fullAddress } from "@/lib/address-line"; // MEH-4467
import { buyerLocaleOptions } from "@/lib/buyer-locale";
import { israelToday } from "@/lib/israel-date";
import { addDays } from "@/lib/order-date";
import { clearMyOrdersNavGate } from "@/lib/my-orders-nav-cache";
import serverConstants from "@/lib/server-constants.json";

/** The route's own bounds, read from the backend (scripts/shared_constants.py). */
const CUSTOM_MAX_DAYS_AHEAD = serverConstants.custom_request_max_days_ahead;
export const CUSTOM_MAX_GUESTS = serverConstants.custom_request_max_guests;
/** The request text shares the order note's limit (CustomRequestIn.text). */
export const CUSTOM_TEXT_MAX = serverConstants.order_note_max;

/** The pending-action type of a guest who left the form to sign in for a photo. */
export const CUSTOM_REQUEST_INTENT = "custom_request";

/** The form fields kept across that sign-in. Never the WhatsApp code. */
const DRAFT_FIELDS = ["day", "guests", "text", "fulfilment", "city", "address", "details", "name", "phone"];

/** Her unsent request to this business (lib/use-kept-draft.js). @param {string} producerId */
export const customRequestKey = (producerId) => `custom-request:${producerId}`;

/**
 * What of the form to keep while she signs in, or closes it unsent.
 * @param {Record<string, any>} form
 */
export function customRequestDraft(form) {
  return Object.fromEntries(
    Object.entries(form).filter(([name, value]) => DRAFT_FIELDS.includes(name) && typeof value === "string" && value !== ""),
  );
}

const SentRequest = z.object({ id: z.uuid(), status_token: z.string().min(20) });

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
 *   phone: string, code?: string, city?: string, address?: string, details?: string,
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
    delivery_address: delivery ? fullAddress(form.address, form.details) || null : null,
  };
}

/**
 * Send it; resolves to the status page's path, as an order does.
 * @param {ReturnType<typeof customRequestBody> & { idempotency_key: string }} body
 * @param {string} [locale] the page's language, for her emails (MEH-4467)
 */
export async function sendCustomRequest(body, locale) {
  const { data } = await api.post("/product-orders/custom", body, buyerLocaleOptions(locale));
  const sent = SentRequest.parse(data);
  clearMyOrdersNavGate();
  return `/order/${sent.id}#t=${encodeURIComponent(sent.status_token)}`;
}
