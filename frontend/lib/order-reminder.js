// @ts-check
/**
 * Module:   order-reminder
 * Purpose:  The ready reminder a business sends a customer of an order she
 *           added herself (MEH-4202, MEH-4200): which day (today, tomorrow or a dated weekday), the
 *           slot, and for a pickup the place. The text is a he.json message;
 *           this module picks the message and fills it.
 * Touches:  nothing — the row turns it into a wa.me link (lib/utils.js).
 * Does NOT: send anything, or cover a site order: the site sends that buyer
 *           its own day-before WhatsApp (backend/app/services/
 *           product_order_outbox.py, day_before) and nothing for an order the
 *           owner added, which is why only those rows offer it. Nor does it
 *           format a slot
 *           for the screen (lib/product-orders.js rangeEnds, which adds bidi
 *           marks a WhatsApp text should not carry).
 * History:  MEH-4202 (creation; delivery days stage 3d)
 */

import { placeOnce } from "@/lib/pickup-point-name"; // MEH-4467
import { dayLabel, handoverOf, hhmm, israelDay } from "@/lib/product-orders";

/** «דנה כהן» → «דנה». A name typed with no space is used whole (MEH-4035). */
export function replyName(/** @type {string | null | undefined} */ full) {
  return (full || "").trim().split(/\s+/)[0] || "";
}

/**
 * "today" / "tomorrow" / "other", on the Israel calendar.
 * @param {string} day "YYYY-MM-DD"
 * @param {string} today "YYYY-MM-DD"
 */
export function dayKind(day, today) {
  if (day === today) return "today";
  const [year, month, date] = today.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, date + 1));
  const pad = (/** @type {number} */ n) => String(n).padStart(2, "0");
  const tomorrow = `${next.getUTCFullYear()}-${pad(next.getUTCMonth() + 1)}-${pad(next.getUTCDate())}`;
  return day === tomorrow ? "tomorrow" : "other";
}

/**
 * The filled reminder for one order.
 * @param {any} order an accepted order
 * @param {{ today: string, locale: string, t: (key: string, values?: Record<string, string>) => string }} ctx
 * @returns {string}
 */
export function reminderText(order, { today, locale, t }) {
  const day = israelDay(order.slot_start) ?? "";
  const values = {
    name: replyName(order.customer_name),
    when: dayKind(day, today),
    date: dayLabel(order.slot_start, locale),
    // MEH-4012: the hour agreed for a day order, when there is one.
    from: hhmm(handoverOf(order).start),
    until: hhmm(handoverOf(order).end),
    place: placeOnce(order.place_label).trim(),
  };
  if (order.fulfilment === "delivery") return t("delivery", values);
  if (order.fulfilment === "shipping") return t("shipping", values); // MEH-4293: a parcel has a day, no hour
  return t(values.place ? "pickup_place" : "pickup", values);
}
