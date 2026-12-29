// @ts-check
"use client";

/**
 * Module:   OrderSharePickup
 * Purpose:  MEH-4467 — «לשלוח לחבר שיאסוף» under the pickup code of an order
 *           the business took on: the code, the day and hours, the address, the
 *           pickup instructions and what to pay, as one message.
 * Does NOT: send a link. The order's link can also cancel the order, so the
 *           friend gets the words only.
 * Related:  components/rescue/ShareCodeButton.jsx (the button, also on a bag);
 *           services/product_order_paid.py due_at_pickup (the sum).
 * History:  MEH-4467 (creation; place and wording chosen by Sapir 29/12/2026).
 */

import { useLocale, useTranslations } from "next-intl";

import ShareCodeButton from "@/components/rescue/ShareCodeButton";
import { dayLabel, handoverOf, rangeEnds, shekelsText } from "@/lib/product-orders";

const COLLECTABLE = new Set(["confirmed", "ready"]);

/**
 * One fact per line; a line with nothing to say is left out.
 * @param {any} order
 * @param {(key: string, values?: Record<string, string>) => string} t  the `order_status` namespace
 * @param {string} locale
 */
export function sharePickupText(order, t, locale) {
  const { start, end, open } = handoverOf(order);
  const { from, until } = rangeEnds(start, end);
  const day = dayLabel(start, locale);
  const due = order.due_at_pickup_agorot;
  return [
    t("share.line_code_at", { business: order.producer_name, code: order.pickup_code }),
    open ? day : `${day}, ${from}–${until}`,
    order.pickup_address,
    order.pickup_address && order.pickup_note ? t("pickup_note", { note: order.pickup_note }) : null,
    due ? t("share.line_say_pay", { price: shekelsText(due) }) : t("share.line_say"),
  ]
    .filter(Boolean)
    .join("\n");
}

/** @param {{ order: any }} props */
export default function OrderSharePickup({ order }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  if (order.fulfilment !== "pickup" || !COLLECTABLE.has(order.status) || !order.pickup_code || order.cant_come) return null;
  return <ShareCodeButton text={sharePickupText(order, t, locale)} size="md" testId="order-share-pickup" />;
}
