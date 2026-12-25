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
 *           the window closed; the server refuses it earlier.
 */
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Pressable from "@/components/ui/Pressable";
import { israelTime } from "@/lib/rescue";

// MEH-3897: the statuses the API lets a business mark as paid (rescue_payment.MARKABLE).
const PAYABLE = ["reserved", "handed"];

/** @typedef {{ busyId: string | null, handOver: (o: any) => void, noShow: (o: any) => void, markPaid: (o: any, paid: boolean) => void }} OrderActions */

/** @param {{ order: any, closed: boolean, tomorrow?: boolean, actions: OrderActions }} props */
export default function RescueOrderRow({ order, closed, tomorrow = false, actions }) {
  const t = useTranslations("rescue.dashboard");
  const busy = actions.busyId === order.id;
  return (
    <li data-testid="rescue-order-row" className="flex flex-wrap items-center gap-x-3 gap-y-2 min-h-touch py-1">
      <span dir="ltr" className="font-headline-md text-lg font-bold tracking-[0.15em] tabular-nums" data-testid="rescue-order-code">
        {order.pickup_code}
      </span>
      <span className="text-sm text-fg-muted">{t("qty", { qty: order.qty })}</span>
      <span className="ms-auto flex items-center gap-2">
        {/* MEH-3702: a bag is handed over, or marked «לא הגיע», on its own day. */}
        {order.status === "reserved" && !tomorrow ? (
          <>
            <Button size="sm" disabled={busy} onClick={() => actions.handOver(order)} data-testid="rescue-order-hand" className="whitespace-nowrap">
              {t("hand_over")}
            </Button>
            {closed && (
              <Pressable
                disabled={busy}
                onClick={() => actions.noShow(order)}
                data-testid="rescue-order-noshow"
                className="whitespace-nowrap inline-flex items-center min-h-touch border border-border px-3 rounded-full text-sm focus-ring disabled:opacity-50"
              >
                {t("no_show")}
              </Pressable>
            )}
          </>
        ) : order.status === "handed" ? (
          <span className="text-sm text-fg-muted" data-testid="rescue-order-handed">
            {t("handed_at", { time: israelTime(order.handed_at) || "" })}
          </span>
        ) : (
          <span className="text-sm text-fg-muted">{t(`status.${order.status}`)}</span>
        )}
      </span>
      <PaidCell order={order} busy={busy} markPaid={actions.markPaid} />
    </li>
  );
}

/**
 * MEH-3897: a business that takes payment ahead (a prepay link) marks the
 * payment received by hand; we never see the money. Undo is one tap.
 * @param {{ order: any, busy: boolean, markPaid: (o: any, paid: boolean) => void }} props
 */
function PaidCell({ order, busy, markPaid }) {
  const t = useTranslations("rescue.dashboard");
  // MEH-4467: on a deposit the mark is the deposit's; the balance is still
  // collected until the bag is handed over.
  const deposit = order.prepay_timing === "deposit";
  // A mark outlives a link removed since: «✓ שולם» and its undo stay.
  if (!(order.prepay || order.paid_at) || !PAYABLE.includes(order.status)) return null;
  return (
    <span className="basis-full flex items-center justify-end gap-2" data-testid="rescue-order-paid-cell">
      {order.paid_at ? (
        <>
          <span className="text-sm text-primary" data-testid="rescue-order-paid">{t(!deposit ? "paid" : order.status === "handed" ? "paid_deposit" : "paid_deposit_rest")}</span>
          <Button variant="text" size="sm" className="shrink-0 whitespace-nowrap" disabled={busy} onClick={() => markPaid(order, false)} data-testid="rescue-order-unpaid">
            {t("unmark_paid")}
          </Button>
        </>
      ) : (
        <Button variant="outlined" size="sm" disabled={busy} onClick={() => markPaid(order, true)} data-testid="rescue-order-mark-paid">
          {t(deposit ? "mark_deposit_paid" : "mark_paid")}
        </Button>
      )}
    </span>
  );
}
