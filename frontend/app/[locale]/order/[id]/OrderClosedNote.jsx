// @ts-check
/**
 * Module:   OrderClosedNote
 * Purpose:  MEH-4467 — under the headline of a closed order: what happened
 *           (for the two headlines that need a second line) and the day the
 *           order was for, which no closed state showed.
 * Touches:  `order_status.*` keys in messages; lib/product-orders.js (day).
 * Does NOT: decide the status or draw the headline (OrderStatusClient).
 * Related:  app/[locale]/order/[id]/OrderStatusClient.jsx
 * History:  MEH-4467 (creation)
 */
"use client";

import { useLocale, useTranslations } from "next-intl";

import { dayLabel, handoverOf } from "@/lib/product-orders";
import { uiNames } from "@/components/ui/UiNames";

const CLOSED = new Set(["handed", "declined", "cancelled", "expired", "no_show"]);
const WITH_BODY = new Set(["expired", "no_show"]);

/** @param {{ order: any }} props */
export default function OrderClosedNote({ order }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  if (!CLOSED.has(order.status)) return null;
  return (
    <div className="space-y-2 text-fg-muted empty:hidden">
      {/* A lapsed proposal's headline already says it was cancelled, uncharged. */}
      {WITH_BODY.has(order.status) && !order.lapsed_proposal && <p data-testid="order-closed-body">{uiNames(t(`${order.status}_body`))}</p>}
      {/* A parcel's slot is the day it leaves, not the order's day. */}
      {order.slot_start && order.fulfilment !== "shipping" && <p data-testid="order-was-for">{t("was_for", { day: dayLabel(handoverOf(order).start, locale) })}</p>}
    </div>
  );
}
