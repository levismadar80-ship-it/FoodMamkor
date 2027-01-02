// @ts-check
"use client";
/**
 * Module:   RescueOrderRow
 * Purpose:  One reservation on the surprise bags screen: its code, how many
 *           bags, and what the business can do with it now.
 * Does NOT: show who the buyer is (the API returns no identity), or call the
 *           server: RescueTab passes `actions`.
 * Related:  components/dashboard/RescueTodayCard.jsx · RescueScheduleStrip.jsx
 * History:  MEH-4480 (taken out of RescueTab.jsx). «לא הגיע» shows only once
 *           the window closed; the server refuses it earlier. MEH-4821: it and
 *           the payment mark moved into the row's ⋮ (Sapir 26/12/2026).
 */
import { useTranslations } from "next-intl";
import AdminRowMenu from "@/components/admin/AdminRowMenu";
import Button from "@/components/ui/Button";
import { israelTime } from "@/lib/rescue";
import MarkedText from "@/components/ui/MarkedText";
import { RESCUE_ORDER_HELD_STATUSES } from "@/lib/server-lists";

// MEH-3897: the statuses the API lets a business mark as paid (rescue_payment.MARKABLE).
const PAYABLE = RESCUE_ORDER_HELD_STATUSES;

/** @typedef {{ busyId: string | null, handOver: (o: any) => void, noShow: (o: any) => void, markPaid: (o: any, paid: boolean) => void }} OrderActions */

/** @param {{ order: any, closed: boolean, tomorrow?: boolean, actions: OrderActions }} props */
export default function RescueOrderRow({ order, closed, tomorrow = false, actions }) {
  const t = useTranslations("rescue.dashboard");
  const tQ = useTranslations("dashboard.producer.questions"); // «אפשרויות עבור: …»
  const busy = actions.busyId === order.id;
  // MEH-3702: a bag is handed over, or marked «לא הגיע», on its own day.
  const open = order.status === "reserved" && !tomorrow;
  const payment = paymentOf(order);
  const menu = rowMenu({ order, payment, busy, late: open && closed, actions, t });
  const payState = payment && (
    <span className={`block ${order.paid_at ? "text-primary" : ""}`} data-testid={order.paid_at ? "rescue-order-paid" : "rescue-order-not-paid"}>
      {order.paid_at ? <MarkedText mark="done">{t(payment.state)}</MarkedText> : t(payment.state)}
    </span>
  );
  return (
    <li data-testid="rescue-order-row" className="flex flex-wrap items-center gap-x-3 min-h-touch py-1">
      <span dir="ltr" className="font-headline-md text-lg font-bold tracking-[0.15em] tabular-nums" data-testid="rescue-order-code">
        {order.pickup_code}
      </span>
      {/* Room for its words: with none asked for, large text squeezed it to a
          few letters a line instead of sending the buttons to the next one. */}
      <span className="min-w-0 flex-1 basis-12 text-sm text-fg-muted">
        <span className="block">{t("qty", { qty: order.qty })}</span>
        {payment && !payment.deposit && payState}
      </span>
      <span className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-x-1">
        <OrderHandover order={order} open={open} busy={busy} onHandOver={() => actions.handOver(order)} />
        <AdminRowMenu touch ariaLabel={tQ("menu_aria", { item: order.pickup_code })} items={menu} />
      </span>
      {/* A deposit says more than fits beside the button: a line of its own. */}
      {payment?.deposit && <span className="basis-full text-sm text-fg-muted">{payState}</span>}
    </li>
  );
}

/** «אשר מסירה» while the bag waits, and what became of it after.
 * @param {{ order: any, open: boolean, busy: boolean, onHandOver: () => void }} props */
function OrderHandover({ order, open, busy, onHandOver }) {
  const t = useTranslations("rescue.dashboard");
  if (open) {
    return (
      <Button size="sm" busy={busy} onClick={onHandOver} data-testid="rescue-order-hand" className="shrink-0 whitespace-nowrap">
        {t("hand_over")}
      </Button>
    );
  }
  if (order.status !== "handed") return <span className="text-sm text-fg-muted">{t(`status.${order.status}`)}</span>;
  return (
    <span className="text-sm text-fg-muted" data-testid="rescue-order-handed">
      <MarkedText mark="done">{t("handed_at", { time: israelTime(order.handed_at) || "" })}</MarkedText>
    </span>
  );
}

/**
 * One button per row, «אשר מסירה»; the rarer marks wait in the ⋮.
 * @param {{ order: any, payment: ReturnType<typeof paymentOf>, busy: boolean, late: boolean, actions: OrderActions, t: (key: string) => string }} props
 *   `late`: a bag of today still waiting after its window closed.
 */
function rowMenu({ order, payment, busy, late, actions, t }) {
  return [
    ...(payment
      ? [{
          key: "paid",
          label: t(order.paid_at ? "unmark_paid" : payment.deposit ? "mark_deposit_paid" : "mark_paid"),
          onSelect: () => actions.markPaid(order, !order.paid_at),
          disabled: busy,
          testId: order.paid_at ? "rescue-order-unpaid" : "rescue-order-mark-paid",
        }]
      : []),
    ...(late
      ? [{ key: "no_show", label: t("no_show"), onSelect: () => actions.noShow(order), disabled: busy, testId: "rescue-order-noshow" }]
      : []),
  ];
}

/**
 * MEH-3897: a business that takes payment ahead (a prepay link) marks the
 * payment received by hand; we never see the money. Undo is one tap. Null when
 * the row has no payment to speak of.
 * @param {any} order
 * @returns {{ deposit: boolean, state: string } | null} state: the message key of what the row says
 */
function paymentOf(order) {
  // MEH-4467: on a deposit the mark is the deposit's; the balance is still
  // collected until the bag is handed over.
  const deposit = order.prepay_timing === "deposit";
  // A mark outlives a link removed since: «שולם» and its undo stay.
  if (!(order.prepay || order.paid_at) || !PAYABLE.includes(order.status)) return null;
  if (!order.paid_at) return { deposit, state: deposit ? "not_paid_deposit" : "not_paid" };
  if (!deposit) return { deposit, state: "paid" };
  return { deposit, state: order.status === "handed" ? "paid_deposit" : "paid_deposit_rest" };
}
