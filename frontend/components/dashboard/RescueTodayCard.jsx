// @ts-check
"use client";
/**
 * Module:   RescueTodayCard
 * Purpose:  One of today's bags, or a past one nobody marked (it carries its
 *           date): where, when, how many are reserved, its
 *           orders with «אשר מסירה», and «לבטל את הסל».
 * Does NOT: decide what is shown or call the server (lib/rescue-day.js builds
 *           the card, RescueTab acts).
 * Related:  components/dashboard/RescueTab.jsx · RescueOrderRow.jsx ·
 *           RescueOfferCancel.jsx
 * States:   no order · waiting only · waiting and dealt with (folded, closed or
 *           open) · all dealt with (the fold alone).
 * History:  MEH-4480 (creation; the orders and the cancel links were two
 *           separate lists, so a business with several points had to match
 *           them by hand) · MEH-4821 (what was already dealt with folds into
 *           one row, Sapir 01/01/2027).
 */
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import RescueNotice from "@/components/dashboard/RescueNotice";
import RescueOfferCancel from "@/components/dashboard/RescueOfferCancel";
import RescueOrderRow from "@/components/dashboard/RescueOrderRow";
import DisclosureRow from "@/components/ui/DisclosureRow";
import Heading from "@/components/ui/Heading";
import { formatDate } from "@/lib/format-date";
import { pickupWindow } from "@/lib/rescue";

/** The box every block of this screen sits in. */
export const RESCUE_CARD = "bg-surface-card border border-border rounded-md p-4";

/**
 * «איסוף 18:00–20:00 · שוריינו 3 מתוך 4», after what names the bag, if anything.
 * @param {(key: string, values?: any) => string} t @param {any} card @param {string} [first]
 */
export function bagLine(t, card, first) {
  const { offer } = card;
  const window = pickupWindow(card);
  return [
    first,
    offer?.status === "active"
      ? t("card_line", { window, n: Number(offer.qty_total) - Number(offer.qty_left), total: offer.qty_total })
      : t("card_window", { window }),
    offer?.status === "cancelled" && t("status.cancelled"),
  ].filter(Boolean).join(" · ");
}

/** Nothing is left to do with it: not waiting for its customer, and no payment to mark. @param {any} order */
const isDealtWith = (order) => order.status !== "reserved" && !(order.status === "handed" && order.prepay && !order.paid_at);

/**
 * The orders that were already dealt with when they were first read fold away.
 * One handed over while the screen is open stays in its place and says so, or
 * the press would look as if the order had vanished.
 * @param {any} card
 */
function useFolded(card) {
  const [ids, setIds] = useState(/** @type {Set<string> | null} */ (null));
  if (ids === null && card.ordersRead) setIds(new Set(card.orders.filter(isDealtWith).map((/** @type {any} */ o) => String(o.id))));
  const folded = card.orders.filter((/** @type {any} */ o) => ids?.has(String(o.id)) && isDealtWith(o));
  return { folded, shown: card.orders.filter((/** @type {any} */ o) => !folded.includes(o)) };
}

/**
 * @param {{
 *   card: any,
 *   place: string,
 *   actions: import("./RescueOrderRow").OrderActions,
 *   cancel: import("./RescueOfferCancel").CancelState,
 *   notice: import("./RescueNotice").Notice,
 * }} props place: the pickup point's name, empty when the business has one point
 */
export default function RescueTodayCard({ card, place, actions, cancel, notice }) {
  const t = useTranslations("rescue.dashboard");
  const tShared = useTranslations();
  const locale = useLocale();
  const { offer, orders } = card;
  const { folded, shown } = useFolded(card);
  const rowsOf = (/** @type {any[]} */ list) => (
    <ul className="space-y-1">
      {list.map((o) => <RescueOrderRow key={o.id} order={o} closed={card.closed} actions={actions} />)}
    </ul>
  );
  return (
    <section className={RESCUE_CARD} data-testid="rescue-today-card">
      <Heading level={3} size={4}>
        {offer?.item_name || place || tShared("rescue.section.title")}
      </Heading>
      <p className="mt-0.5 text-sm text-fg-muted" data-testid="rescue-today-line">
        {/* An item card is titled by the item, so its point goes on the line. */}
        {bagLine(t, card, card.date ? formatDate(card.date, locale) : offer?.item_name && place)}
      </p>
      <div className="mt-3 border-t border-border pt-2 space-y-2">
        {orders.length === 0 ? card.ordersRead && (
          <p className="py-1 text-sm text-fg-muted" data-testid="rescue-orders-empty">{t("orders_empty")}</p>
        ) : shown.length > 0 && rowsOf(shown)}
        {folded.length > 0 && (
          <DisclosureRow
            testId="rescue-orders-done"
            className="!border-t-0"
            label={<span className="text-sm font-medium text-primary">{t(shown.length > 0 ? "orders_done_more" : "orders_done", { count: folded.length })}</span>}
          >
            {rowsOf(folded)}
          </DisclosureRow>
        )}
        <RescueNotice notice={notice} at="orders" id={card.id} />
        {card.cancellable && (
          <RescueOfferCancel offer={offer} place={place} open={orders.filter((/** @type {any} */ o) => o.status === "reserved").length} cancel={cancel} />
        )}
        <RescueNotice notice={notice} at="cancel" id={card.id} />
      </div>
    </section>
  );
}
