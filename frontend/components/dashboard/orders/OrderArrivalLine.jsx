// @ts-check
/**
 * Module:   OrderArrivalLine
 * Purpose:  The line under the pickup time on the business's order card that
 *           says what the buyer answered to the day-before WhatsApp reminder:
 *           «לא מסתדר לי», «אישרו … שיגיעו לאסוף», or no answer yet.
 * Does NOT: decide anything about the order (no status change, no button);
 *           the stamps come from backend services/product_order_arrival.py
 *           and product_order_outbox.py (arrival_asked_at).
 * Related:  components/dashboard/orders/OrderCard.jsx (OrderHead) ·
 *           frontend/__tests__/OrderCardArrivalConfirmed.test.jsx
 * History:  Sapir 15/12/2026 (confirm line); 16/12 «לא מסתדר לי» and
 *           «עוד לא ענו» (Refs MEH-4467).
 */
import { useTranslations } from "next-intl";
import { CheckCircle, Clock, PhoneCall } from "@phosphor-icons/react";
import { ORDER_ACCEPTED_STATUSES } from "@/lib/server-lists";

/** The statuses a tap can stamp (backend product_order_arrival._OPEN). */
const ARRIVAL_OPEN = new Set(ORDER_ACCEPTED_STATUSES);
const ICON_SIZE = 16;

/**
 * Which line, if any. Only while the order is open: the stamps stay after a
 * cancel or a no-show. The backend clears the other stamp on each tap, so at
 * most one of cant / confirmed is set; cant is checked first anyway.
 * @param {any} order
 * @returns {"cant" | "confirmed" | "unanswered" | null}
 */
function arrivalState(order) {
  if (!ARRIVAL_OPEN.has(order.status)) return null;
  if (order.arrival_cant_at) return "cant";
  if (order.arrival_confirmed_at) return "confirmed";
  if (order.arrival_asked_at) return "unanswered";
  return null;
}

const LOOK = new Map([
  ["cant", { Icon: PhoneCall, weight: "bold", tone: "font-semibold text-warning-800", key: "arrival_cant" }],
  ["confirmed", { Icon: CheckCircle, weight: "fill", tone: "font-semibold text-primary", key: "arrival_confirmed" }],
  ["unanswered", { Icon: Clock, weight: "regular", tone: "text-fg-muted", key: "arrival_unanswered" }],
]);

/** @param {{ order: any }} props */
export default function OrderArrivalLine({ order }) {
  const tOrders = useTranslations("dashboard.producer.orders");
  const state = arrivalState(order);
  const look = state === null ? undefined : LOOK.get(state);
  if (!look) return null;
  const { Icon, weight, tone, key } = look;
  return (
    <p className={`flex items-start gap-1.5 text-sm ${tone}`} data-testid={`order-arrival-${state}`}>
      {/* @ts-ignore — Phosphor's weight is a string union */}
      <Icon size={ICON_SIZE} weight={weight} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>{tOrders(key)}</span>
    </p>
  );
}
