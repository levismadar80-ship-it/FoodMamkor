// @ts-check
"use client";

/**
 * Module:   OrderSharePickup
 * Purpose:  MEH-4467 — «שיתוף פרטי האיסוף» under the pickup code of an order
 *           the business took on: the code, the day and hours, the address, the
 *           pickup instructions and what to pay, as one message.
 * Does NOT: send a link. The order's link can also cancel the order, so the
 *           friend gets the words only.
 * Related:  components/ui/ShareCodeButton.jsx (the button, also on a bag);
 *           services/product_order_paid.py due_at_pickup (the sum).
 * History:  MEH-4467 (creation; place, wording and the row with the calendar button chosen by Sapir 29/12/2026).
 */

import { useLocale, useTranslations } from "next-intl";

import ShareCodeButton from "@/components/ui/ShareCodeButton";
import { orderReadRecently } from "@/lib/order-read-age";
import { hyphenBeforeLatin } from "@/lib/latin-prefix";
import { dayLabel, handoverOf, rangeEnds, shekelsText } from "@/lib/product-orders";
import { ORDER_ACCEPTED_STATUSES } from "@/lib/server-lists";

const COLLECTABLE = new Set(ORDER_ACCEPTED_STATUSES);

/**
 * One fact per line; a line with nothing to say is left out.
 * @param {any} order
 * @param {(key: string, values?: Record<string, string>) => string} t  the `order_status` namespace
 * @param {(key: string, values?: Record<string, string>) => string} tBag  the `rescue` namespace: a bag says the same at the counter
 * @param {string} locale
 */
function sharePickupText(order, t, tBag, locale) {
  const { start, end, open } = handoverOf(order);
  const { from, until } = rangeEnds(start, end);
  const day = dayLabel(start, locale);
  // The business may have logged a payment or set another price since the last
  // answer; without a recent one the message says no sum.
  const due = orderReadRecently(order) ? order.due_at_pickup_agorot : null;
  return [
    hyphenBeforeLatin(t("share.line_code_at", { business: order.producer_name, code: order.pickup_code })),
    open ? day : `${day}, ${from}–${until}`,
    order.pickup_address,
    order.pickup_address && order.pickup_note ? t("pickup_note", { note: order.pickup_note }) : null,
    due ? tBag("share.line_say_pay", { price: shekelsText(due) }) : tBag("confirm.say_at_counter"),
  ]
    .filter(Boolean)
    .join("\n");
}

/** @param {{ order: any }} props */
export default function OrderSharePickup({ order }) {
  const t = useTranslations("order_status");
  const tBag = useTranslations("rescue");
  const locale = useLocale();
  if (order.fulfilment !== "pickup" || !COLLECTABLE.has(order.status) || !order.pickup_code || order.cant_come) return null;
  return <ShareCodeButton text={() => sharePickupText(order, t, tBag, locale)} size="md" testId="order-share-pickup" />;
}
