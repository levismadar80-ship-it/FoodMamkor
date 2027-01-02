// @ts-check
/**
 * Module:   order-repeat
 * Purpose:  A buyer's weekly repeat of an order (MEH-3933): the weekday and
 *           time it repeats on, on the Israel clock, and the two ways to stop
 *           it — the buyer from her status page, the business from the order.
 * Touches:  POST /product-orders/status/repeat/stop (token in the body) ·
 *           POST /producers/me/product-orders/{id}/repeat/stop.
 * Does NOT: make the weekly orders — the server's hourly job does
 *           (backend/app/services/product_order_repeat.py). Does NOT hold copy:
 *           `order_repeat.*` keys in messages.
 * Related:  components/public/OrderSheetRepeat.jsx,
 *           app/[locale]/order/[id]/OrderRepeatBlock.jsx,
 *           components/dashboard/orders/OrderRepeatControl.jsx
 * History:  MEH-3933 (creation, 27/11/2026) · MEH-4467 (canRepeatWeekly; its line above
 *           the products was removed 27/12/2026, Sapir: nothing under «מוצרים»)
 */

import api from "@/lib/api";
import {
  StopOrderRepeatProducersMeProductOrdersOrderIdRepeatStopPostResponse,
  StopOwnRepeatProductOrdersStatusRepeatStopPostResponse,
} from "@/lib/generated/api.zod";
import { hhmm } from "@/lib/product-orders";
import { israelWeekday, slotsForProducts } from "@/lib/product-weekdays";
import SHARED from "@/lib/server-constants.json";

// A week's order is made seven days before its slot, so a product asked for
// earlier than that cannot repeat.
const REPEAT_LEAD_DAYS_MAX = SHARED.order_repeat_lead_days_max;
const WEEK_HOURS = 7 * 24;

/**
 * A business that asks for a whole week's notice on every order: next week's
 * order is made when this week's slot begins, so it would always be too late.
 * @param {{ lead_time_hours?: number | null } | null | undefined} menu
 */
export const asksForAWeek = (menu) => (menu?.lead_time_hours ?? 0) >= WEEK_HOURS;

/**
 * Can anything on this menu be ordered every week? The rules the server
 * refuses by (product_order_repeat.start_repeat, and no parcel): not alcohol,
 * not asked for more than a week ahead, not sold only until a day, by pickup or delivery, on a day the
 * product is made, and not from a business that asks for a week's notice.
 * @param {import("@/lib/order-cart").OrderMenu | null} menu
 */
export function canRepeatWeekly(menu) {
  if (!menu || asksForAWeek(menu)) return false;
  const byHand = menu.slots.filter((slot) => slot.fulfilment === "pickup" || slot.fulfilment === "delivery");
  return menu.products.some(
    (p) =>
      p.in_stock &&
      !p.contains_alcohol &&
      !p.available_until &&
      (p.lead_days ?? 0) <= REPEAT_LEAD_DAYS_MAX &&
      slotsForProducts(byHand, [p]).length > 0,
  );
}

/**
 * The day and time a slot repeats on, e.g. { day: "שישי", time: "10:00", hour: "set" }.
 * `hour` is "open" when the buyer picks only a day: the slot's hour is then a
 * placeholder, and the texts leave it out.
 * @param {string} slotStart ISO
 * @param {string} daysLong `product_weekdays.days_long`, Sunday first
 * @param {boolean} [dayOnly]
 */
export function repeatWhen(slotStart, daysLong, dayOnly = false) {
  return { day: daysLong.split(",")[israelWeekday(slotStart)] ?? "", time: hhmm(slotStart), hour: dayOnly ? "open" : "set" };
}

/**
 * The same for an order of a repeat. Its own day may have been moved for one
 * week, so the day comes from the repeat.
 * @param {{ slot_start: string, repeat_slot_start?: string | null, time_coordinated?: boolean }} order
 * @param {string} daysLong
 */
export const orderRepeatWhen = (order, daysLong) =>
  repeatWhen(order.repeat_slot_start ?? order.slot_start, daysLong, Boolean(order.time_coordinated));

/** @param {{ token?: string, order_id?: string }} ref */
export async function stopRepeatAsBuyer(ref) {
  // A link that carries its token needs no login (lib/buyer-order.js authFor).
  const config = ref.token ? /** @type {any} */ ({ _noAuth: true }) : undefined;
  const { data } = await api.post("/product-orders/status/repeat/stop", ref, config);
  return StopOwnRepeatProductOrdersStatusRepeatStopPostResponse.parse(data);
}

/** @param {string} orderId */
export async function stopRepeatAsBusiness(orderId) {
  const { data } = await api.post(`/producers/me/product-orders/${orderId}/repeat/stop`, {});
  return StopOrderRepeatProducersMeProductOrdersOrderIdRepeatStopPostResponse.parse(data);
}
