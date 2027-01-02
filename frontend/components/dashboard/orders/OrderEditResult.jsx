// @ts-check
"use client";

/**
 * Module:   OrderEditResult
 * Purpose:  What a saved change did, on the order's card until it is closed (OrderResultBox):
 *           the sum before and after, and who tells the customer: the site
 *           (lib/order-updates.js), or the business with a ready message to
 *           send or copy.
 * Does NOT: send anything: the business sends the WhatsApp from its own phone.
 * Related:  OrderEditDialog.jsx, components/ShareMessageActions.jsx,
 *           PrepSoldOut.jsx (the same after «נגמר»)
 * History:  Refs MEH-3962 (creation, 26/12/2026); MEH-4467 (the site tells a
 *           customer who ordered on it, 29/12/2026; off until Sapir says)
 */

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";

import Button from "@/components/ui/Button";
import { surfaceLook } from "@/components/ui/surface-look";
import ShareMessageActions from "@/components/ShareMessageActions";
import { replyName } from "@/lib/order-reminder";
import { dayLabel, shekelsText, toPayAgorot } from "@/lib/product-orders";
import { siteTells } from "@/lib/order-updates";  // MEH-4467
import useLineText from "./use-line-text";

/**
 * What a saved change did, in focus until she closes it. OrderLate.jsx shows a later hour in it.
 * @param {{ testId: string, onClose: () => void, className?: string, closeClassName?: string, children: import("react").ReactNode }} props
 */
export function OrderResultBox({ testId, onClose, className = "", closeClassName = "", children }) {
  const tDash = useTranslations("dashboard.producer");
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} tabIndex={-1} className={`${surfaceLook("line", "row")} space-y-2 p-3 text-sm focus-ring ${className}`} data-testid={testId}>
      {children}
      <Button type="button" variant="text" size="sm" className={closeClassName} onClick={onClose} data-testid={`${testId}-close`}>{tDash("whats_new.card_close")}</Button>
    </div>
  );
}

/** @param {{ before: any, order: any, onClose: () => void }} props the order as it was, and as it is now */
export default function OrderEditResult({ before, order, onClose }) {
  const t = useTranslations("dashboard.producer.orders.edit");
  const tOrders = useTranslations("dashboard.producer.orders");
  const locale = useLocale();
  const lineText = useLineText();
  const site = siteTells(order);
  const [was, now] = [toPayAgorot(before), toPayAgorot(order)];
  const message = t(order.paid_at ? "message_paid" : "message", {
    name: replyName(order.customer_name),
    day: dayLabel(order.slot_start, locale),
    items: order.items.map(lineText).join("\n"),
    total: shekelsText(now),
  });
  return (
    <OrderResultBox testId="order-edit-result" onClose={onClose}>
      <p className="font-semibold">{was === now ? t("saved_same") : t("saved", { before: shekelsText(was), after: shekelsText(now) })}</p>
      {before.paid_at && !order.paid_at && <p className="text-warning-800">{t("unpaid_again")}</p>}
      <p>{!order.customer_phone ? t("tell_no_phone") : site ? tOrders("site_tells") : t("tell")}</p>
      {!site && order.customer_phone && <ShareMessageActions text={message} phone={order.customer_phone} testIdPrefix="order-edit-tell" />}
    </OrderResultBox>
  );
}
