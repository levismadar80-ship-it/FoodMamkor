// @ts-check
"use client";

/**
 * Module:   OrderEditResult
 * Purpose:  What a saved change did, on the order's card until it is closed:
 *           the sum before and after, and that the site tells the customer. An
 *           order the business added itself gets no message from the site, so
 *           there a ready one to send or copy.
 * Does NOT: send anything: the business sends the WhatsApp from its own phone.
 * Related:  OrderEditDialog.jsx, components/ShareMessageActions.jsx,
 *           PrepSoldOut.jsx (the same after «נגמר»)
 * History:  Refs MEH-3962 (creation, 26/12/2026); MEH-4467 (the site tells a
 *           customer who ordered on it, 29/12/2026)
 */

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import ShareMessageActions from "@/components/ShareMessageActions";
import { replyName } from "@/lib/order-reminder";
import { dayLabel, shekelsText, toPayAgorot } from "@/lib/product-orders";
import useLineText from "./use-line-text";

/** @param {{ before: any, order: any, onClose: () => void }} props the order as it was, and as it is now */
export default function OrderEditResult({ before, order, onClose }) {
  const t = useTranslations("dashboard.producer.orders.edit");
  const tOrders = useTranslations("dashboard.producer.orders");
  const tDash = useTranslations("dashboard.producer");
  const locale = useLocale();
  const lineText = useLineText();
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => box.current?.focus(), []);
  const own = order.source === "owner";
  const [was, now] = [toPayAgorot(before), toPayAgorot(order)];
  const message = t(order.paid_at ? "message_paid" : "message", {
    name: replyName(order.customer_name),
    day: dayLabel(order.slot_start, locale),
    items: order.items.map(lineText).join("\n"),
    total: shekelsText(now),
  });
  return (
    <div ref={box} tabIndex={-1} className="space-y-2 rounded-md border border-border p-3 text-sm focus-ring" data-testid="order-edit-result">
      <p className="font-semibold">{was === now ? t("saved_same") : t("saved", { before: shekelsText(was), after: shekelsText(now) })}</p>
      {before.paid_at && !order.paid_at && <p className="text-warning-800">{t("unpaid_again")}</p>}
      <p>{!order.customer_phone ? t("tell_no_phone") : own ? t("tell") : tOrders("site_tells")}</p>
      {own && order.customer_phone && <ShareMessageActions text={message} phone={order.customer_phone} testIdPrefix="order-edit-tell" />}
      <Button type="button" variant="text" size="sm" onClick={onClose} data-testid="order-edit-result-close">{tDash("whats_new.card_close")}</Button>
    </div>
  );
}
