// @ts-check
"use client";

/**
 * Module:   OrderMyDetails
 * Purpose:  MEH-4467 — what the buyer wrote in the form, on an order that is
 *           still open: her name, the end of her phone number and her note,
 *           so a wrong number or a forgotten request is seen in time to call
 *           the business.
 * Touches:  nothing; name, phone_masked and note arrive with the order.
 * Does NOT: show the address or the whole phone. The page opens with a link
 *           and no sign-in, and a link can be passed on; the server keeps
 *           both out of the answer (product_order_views.py). Draws nothing on
 *           a finished order, and no note on a custom request, whose text is
 *           already shown as the order itself.
 * Related:  OrderStatusClient.jsx
 * History:  MEH-4467 (creation, 27/12/2026).
 */

import { useTranslations } from "next-intl";

import { isolate } from "@/lib/bidi";
import { isOpenOrder } from "@/lib/buyer-order";

/** @param {{ order: any }} props */
export default function OrderMyDetails({ order }) {
  const t = useTranslations("order_status");
  if (!isOpenOrder(order.status)) return null;
  const digits = (order.phone_masked ?? "").replaceAll("•", "");
  const note = order.is_custom ? null : order.note;
  if (!digits && !note) return null;
  return (
    <div className="space-y-1 text-sm text-fg-muted" data-testid="order-my-details">
      {digits && <p>{t("my_contact", { name: isolate(order.customer_name ?? ""), digits })}</p>}
      {note && <p className="whitespace-pre-line [overflow-wrap:anywhere]" data-testid="order-my-note">{t("my_note", { note: isolate(note) })}</p>}
    </div>
  );
}
