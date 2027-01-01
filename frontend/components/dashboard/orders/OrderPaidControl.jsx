// @ts-check
"use client";

/**
 * Module:   OrderPaidControl
 * Purpose:  On the business's order card (MEH-3962): «לסמן כשולם», or, once
 *           marked, «✓ שולם» with an undo; and while the order is still owed
 *           for, a WhatsApp button with a ready payment reminder; under it
 *           the payment log (OrderPayments.jsx, deposit and balance).
 * Touches:  POST /producers/me/product-orders/{id}/paid via lib/order-paid.js.
 *           The reminder opens wa.me in the business's own WhatsApp; the
 *           site sends nothing.
 * Does NOT: show the «לא שולם» badge (OrderCard's head does) or filter the
 *           list (OrdersBoard does).
 * Related:  components/dashboard/RescueTab.jsx (the same mark for a rescue
 *           bag, MEH-3897), lib/order-paid.js
 * History:  MEH-3962 (creation, 27/11/2026; review round 1: no sum for an
 *           estimate, no reminder without a phone)
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { WhatsappLogo } from "@phosphor-icons/react";

import Button from "@/components/ui/Button";
import MarkedText from "@/components/ui/MarkedText";
import InlineMessage from "@/components/ui/InlineMessage";
import { detailToMessage } from "@/lib/errors";
import { canMarkPaid, isOwed, setOrderPaid } from "@/lib/order-paid";
import { leftAgorot } from "@/lib/order-payments";
import { shekelsText } from "@/lib/product-orders";
import { getWhatsAppHref } from "@/lib/utils";

import OrderPayments from "./OrderPayments";  // MEH-3962

/** @param {{ order: any, payLink?: string | null }} props */
function ReminderButton({ order, payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.paid");
  // A weighed order with no final total yet: an estimate is not a sum to ask for.
  const exact = !order.has_estimate || (order.final_total_agorot ?? null) !== null;
  // MEH-4467: a logged deposit was paid; only the rest is asked for.
  const left = leftAgorot(order);
  if (exact && left === 0) return null;
  const total = exact ? shekelsText(left) : null;
  // MEH-4199: her prepay link, only with a final sum (the buyer's page shows
  // it on the same rule, product_order_views.order_prepay_link).
  let text;
  if (total !== null && payLink) text = t("reminder_text_link", { name: order.customer_name, total, link: payLink });
  else if (total !== null) text = t("reminder_text", { name: order.customer_name, total });
  else text = t("reminder_text_no_total", { name: order.customer_name });
  // REUSES: components/dashboard/orders/OrderWeekShareCard.jsx:42 — a WhatsApp
  // button that opens wa.me in a new tab (no raw <a>, MEH-3829).
  const send = () => window.open(getWhatsAppHref(order.customer_phone, text), "_blank", "noopener,noreferrer");
  return (
    <Button
      variant="text"
      size="sm"
      onClick={send}
      leadingIcon={<WhatsappLogo size={16} aria-hidden="true" />}
      data-testid="order-paid-remind"
    >
      {t("remind")}
    </Button>
  );
}

/** Whether an order has anything to say or do about its payment. @param {any} order */
export function hasPayment(order) {
  return Boolean(order.paid_at) || canMarkPaid(order) || (order.payments ?? []).length > 0;
}

/** @param {{ order: any, onChanged: (order: any) => void, payLink?: string | null }} props */
export default function OrderPaidControl({ order, onChanged, payLink = null }) {
  const t = useTranslations("dashboard.producer.orders.paid");
  const tActions = useTranslations("dashboard.producer.orders.actions");
  const tRescue = useTranslations("rescue.dashboard");  // «ביטול הסימון», one key (MEH-3897)
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const logged = (order.payments ?? []).length > 0;
  if (!hasPayment(order)) return null;

  const press = async (/** @type {boolean} */ paid) => {
    setBusy(true);
    setError("");
    try {
      onChanged(await setOrderPaid(order.id, paid));
    } catch (err) {
      setError(detailToMessage(/** @type {any} */ (err)?.response?.data?.detail) || tActions("failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2" data-testid="order-paid-control">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {order.paid_at ? (
          <>
            <span className="text-sm font-medium text-primary" data-testid="order-paid"><MarkedText mark="done">{t("paid")}</MarkedText></span>
            <Button variant="text" size="sm" loading={busy} onClick={() => press(false)} data-testid="order-paid-undo">
              {tRescue("unmark_paid")}
            </Button>
          </>
        ) : (
          // A cancelled order with a logged deposit shows only its log.
          canMarkPaid(order) && (
            <Button variant="outlined" size="sm" loading={busy} onClick={() => press(true)} data-testid="order-paid-mark">
              {t("mark")}
            </Button>
          )
        )}
        {/* An erased buyer (deleted account) has no phone to remind. */}
        {isOwed(order) && order.customer_phone && <ReminderButton order={order} payLink={payLink} />}
      </div>
      {error && <InlineMessage tone="error">{error}</InlineMessage>}
      {/* A cancelled order keeps its log: the deposit may be owed back. */}
      {(canMarkPaid(order) || logged) && <OrderPayments order={order} onChanged={onChanged} />}
    </div>
  );
}
