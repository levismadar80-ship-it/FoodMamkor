// @ts-check
/**
 * Module:   OrderClosedNote
 * Purpose:  MEH-4467 — under the headline of a closed order: what happened
 *           (for the headlines that need a second line) and the day the
 *           order was for, which no closed state showed.
 * Touches:  `order_status.*` keys in messages; lib/product-orders.js (day).
 * Does NOT: decide the status or draw the headline (OrderStatusClient).
 * Related:  app/[locale]/order/[id]/OrderStatusClient.jsx
 * History:  MEH-4467 (creation)
 */
"use client";

import { useLocale, useTranslations } from "next-intl";

import { dayLabel, handoverOf } from "@/lib/product-orders";
import { ORDER_CLOSED_STATUSES } from "@/lib/server-lists";
import { uiNames } from "@/components/ui/UiNames";

const CLOSED = new Set(ORDER_CLOSED_STATUSES);
const WITH_BODY = new Set(["declined", "expired", "no_show"]);

/**
 * The message under the headline, or null. A lapsed proposal's headline
 * already says it was cancelled, uncharged.
 * @param {{ status: string, lapsed_proposal?: boolean }} order
 */
export const closedBodyKey = (order) => (WITH_BODY.has(order.status) && !order.lapsed_proposal ? `${order.status}_body` : null);

/** @param {{ order: any }} props */
export default function OrderClosedNote({ order }) {
  const t = useTranslations("order_status");
  const locale = useLocale();
  if (!CLOSED.has(order.status)) return null;
  const body = closedBodyKey(order);
  return (
    <div className="space-y-2 text-fg-muted empty:hidden">
      {body && <p data-testid="order-closed-body">{uiNames(t(body))}</p>}
      {/* A parcel's slot is the day it leaves, not the order's day. */}
      {order.slot_start && order.fulfilment !== "shipping" && <p data-testid="order-was-for">{t("was_for", { day: dayLabel(handoverOf(order).start, locale) })}</p>}
    </div>
  );
}
