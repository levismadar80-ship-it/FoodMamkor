// @ts-check
"use client";
/**
 * Module:   OrderSheetSummary
 * Purpose:  The order sheet's short lines around the send button: the money
 *           (products / delivery / total, for a delivery), the last moment to
 *           send for the picked slot, what happens after sending, and why
 *           «שליחת הבקשה» is still grey.
 * Does NOT: price anything (the quote from POST /product-orders/quote does),
 *           or decide when the button is enabled (OrderSheet.jsx does, and
 *           SendHint is given the same facts).
 * Related:  components/public/OrderSheet.jsx, lib/order-sheet.js (orderByDeadline)
 * History:  MEH-4004 (creation: the breakdown, the order-by line, the after-send
 *           line, the grey-button hint); Baymard 20/12 a pickup shows its total
 *           line too, not only on the button; MEH-4857 the bar towards free delivery;
 *           MEH-4467 OrderRecap (how, when and where, above the sum),
 *           OrderMinimum (how much is missing, under the products)
 */

import { useLocale, useTranslations } from "next-intl";

import MinOrderProgress from "@/components/public/MinOrderProgress"; // MEH-4857
import { formatAgorot } from "@/lib/money";
import { pickedTotalAgorot } from "@/lib/order-cart";
import { orderByDeadline } from "@/lib/order-sheet";
import { pickedTotalAgorot } from "@/lib/order-cart";
import { formatAgorot } from "@/lib/money";
import { isolate } from "@/lib/bidi";
import { dayLabel, hhmm, israelDay, rangeEnds, shekelsText } from "@/lib/product-orders";
import { useNow } from "@/lib/use-israel-today";
import DotFacts from "@/components/ui/DotFacts";

/**
 * How much is missing to the business's minimum, in the words and the bar of
 * /cart. Without it the buyer picked a day and an hour before the server said no.
 * The business writing down an order is not bound by its own minimum (`manual`).
 * @param {{ picks: Record<string, number>, menu: { products: any[], min_order_agorot?: number | null }, manual?: boolean }} props
 */
export function OrderMinimum({ picks, menu, manual = false }) {
  const t = useTranslations("producer.detail.order_cart");
  const minimum = manual ? null : menu.min_order_agorot;
  const total = pickedTotalAgorot(picks, menu.products);
  return <MinOrderProgress className="mt-3" total={total} minimum={minimum} shortText={t("min_short", { sum: formatAgorot((minimum ?? 0) - total) })} />;
}

/**
 * What is missing to the business's minimum, once the quote was refused for it;
 * null for any other answer, and when the menu on screen no longer explains it.
 * @param {string | null | undefined} code the quote's refusal
 * @param {import("@/lib/order-cart").Picks} picks
 * @param {{ min_order_agorot?: number | null, products: import("@/lib/order-cart").MenuProduct[] }} menu
 */
export function belowMinimum(code, picks, menu) {
  if (code !== "order_below_minimum") return null;
  const minimum = menu.min_order_agorot ?? 0;
  const total = pickedTotalAgorot(picks, menu.products);
  return total < minimum ? { total, minimum } : null;
}

/**
 * MEH-4821: over the grey send button, the same words and bar as the order bar
 * and /cart. The refusal alone, far above, did not say how much to add.
 * @param {{ below: { total: number, minimum: number } | null }} props
 */
export function BelowMinimum({ below }) {
  const t = useTranslations("producer.detail.order_cart");
  if (!below) return null;
  return <MinOrderProgress className="mb-3" total={below.total} minimum={below.minimum} shortText={t("min_short", { sum: formatAgorot(below.minimum - below.total) })} testId="order-sheet-below-minimum" />;
}

/**
 * With a quantity deal, «הנחת כמות» is its own row and «מוצרים» is the sum
 * before it (the quote's subtotal is after it), so the rows add up.
 * For a delivery: «מוצרים / משלוח / סה״כ». For a pickup: «סה״כ» alone, since
 * products and total are the same sum (Baymard: the order total is said in the
 * summary, not only on the send button).
 * MEH-4857: under them, for a delivery or a parcel with a free-delivery
 * threshold, how much is left to it («עוד X למשלוח חינם») over a bar.
 * @param {{ quote: { subtotal_agorot: number, delivery_fee_agorot: number, total_agorot: number, has_estimate: boolean, free_above_agorot?: number | null, deal_saving_agorot?: number | null } | null, delivery: boolean, manual?: boolean }} props
 * `manual`: an order the owner writes down (MEH-4200); the bar speaks to a buyer, so it is not drawn.
 */
export function OrderTotals({ quote, delivery, manual = false }) {
  const t = useTranslations("producer.detail.order_sheet");
  if (!quote) return null;
  const upTo = quote.has_estimate;
  const saving = quote.deal_saving_agorot ?? 0;
  return (
    // The live region wraps the list: a role on the <dl> itself would drop its term/value pairing.
    <div role="status" className="mt-4">
    <dl className="space-y-1 text-sm" data-testid="order-sheet-totals">
      {delivery && <>
      <div className="flex justify-between gap-3 text-fg-muted">
        <dt>{t("subtotal_label")}</dt>
        <dd data-testid="order-sheet-subtotal">{t(upTo ? "amount_estimate" : "amount", { amount: shekelsText(quote.subtotal_agorot + saving) })}</dd>
      </div>
      <div className="flex justify-between gap-3 text-fg-muted">
        <dt>{t("delivery")}</dt>
        <dd data-testid="order-sheet-fee">
          {quote.delivery_fee_agorot > 0 ? t("amount", { amount: shekelsText(quote.delivery_fee_agorot) }) : t("delivery_free")}
        </dd>
      </div>
      </>}
      {saving > 0 && (
        <div className="flex justify-between gap-3 text-fg-muted">
          <dt>{t("deal_saving_label")}</dt>
          <dd data-testid="order-total-deal-saving">
            {t.rich("deal_saving_amount", {
              amount: shekelsText(saving),
              num: (chunks) => <bdi dir="ltr">{chunks}</bdi>,
            })}
          </dd>
        </div>
      )}
      <div className="flex justify-between gap-3 font-medium text-text">
        <dt>{t("total_label")}</dt>
        <dd data-testid="order-sheet-total">{t(upTo ? "amount_estimate" : "amount", { amount: shekelsText(quote.total_agorot) })}</dd>
      </div>
    </dl>
    {delivery && !manual && quote.free_above_agorot ? (
      <MinOrderProgress
        className="mt-3"
        testId="order-sheet-free-delivery"
        total={quote.subtotal_agorot}
        minimum={quote.free_above_agorot}
        shortText={t("free_delivery_short", { sum: t("amount", { amount: shekelsText(quote.free_above_agorot - quote.subtotal_agorot) }) })}
        reachedText={t("free_delivery_reached")}
        reachedAlways
      />
    ) : null}
    </div>
  );
}

/**
 * MEH-4467: what she is about to send, in one line above the sum: how, when
 * and where. The form is long on a phone, and the day and the point she
 * picked have scrolled away by the time she reaches the button. The words
 * are those of the choice above. A day with no hour names the day alone.
 * @param {{ slot?: { start: string, end: string }, way: string, dayOnly: boolean, place: string }} props
 *   place: the pickup point; empty for a delivery, whose address she just typed.
 */
export function OrderRecap({ slot, way, dayOnly, place }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  if (!slot) return null;
  const { from, until } = rangeEnds(slot.start, slot.end);
  const day = dayLabel(slot.start, locale);
  const when = dayOnly || way === "shipping" ? day : `${day}, ${from}–\u2060${until}`;
  const parts = [t(way), when, place && isolate(place)].filter(Boolean);
  return <DotFacts className="mt-4 text-sm text-text [overflow-wrap:anywhere]" data-testid="order-sheet-recap" facts={parts} />;
}

/**
 * «כדי לקבל ב…, שלחו את הבקשה עד …» when the picked slot closes within a day.
 * @param {{ slot: string, leadHours: number, closesAt?: (string | null)[] }} props
 */
export function OrderByLine({ slot, leadHours, closesAt }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  const now = useNow().getTime();
  const by = slot ? orderByDeadline(slot, { leadHours, now, closesAt }) : null;
  if (!by) return null;
  // On the slot's own day the time is enough; else the deadline's day too.
  const sameDay = israelDay(by) === israelDay(slot);
  return (
    <p className="text-sm text-text" data-testid="order-sheet-order-by">
      {t("order_by", { day: dayLabel(slot, locale), by: sameDay ? hhmm(by) : `${dayLabel(by, locale)}, ${hhmm(by)}` })}
    </p>
  );
}

/**
 * Why the send button is grey, in the order she can fix it. Nothing when it
 * is enabled, in the owner's preview (its own label says why), or when a
 * message already explains it (no slots, a day conflict, a quote error).
 * @param {{ explained: boolean, slot: string, quote: unknown, needsCity: boolean, dayOnly?: boolean, needsPlace?: boolean, wrongAmount?: boolean, quoteFailed?: boolean }} props
 *   dayOnly: the business takes a day and agrees the hour, so a day is missing.
 *   needsPlace: MEH-4191, two pickup points and none picked yet.
 *   quoteFailed: the price could not be read, so there is nothing to send yet.
 */
export function SendHint({ explained, slot, quote, needsCity, dayOnly = false, needsPlace = false, wrongAmount = false, quoteFailed = false }) {
  const t = useTranslations("producer.detail.order_sheet");
  // The order she meets them in the form: the city sits above the times
  // (MEH-4207), so a missing city is named before a missing time (MEH-4231).
  const reasons = /** @type {[boolean, string][]} */ ([
    [wrongAmount, "fix_amount"],
    [needsCity, "needs_city"],
    [needsPlace, "pick_place"],
    [!slot, dayOnly ? "pick_day" : "pick_slot"],
    [quoteFailed, "needs_quote"],
    [!quote, "quote_pending"],
  ]);
  const key = explained ? null : reasons.find(([on]) => on)?.[1];
  // The live region is always there and only its text changes: a region
  // mounted already filled is often not announced.
  return (
    <div aria-live="polite" data-testid="order-sheet-send-hint-region">
      {key && (
        <p className="mt-2 text-sm text-fg-muted" data-testid={key === "needs_city" ? "order-sheet-needs-city" : "order-sheet-send-hint"}>
          {t(key)}
        </p>
      )}
    </div>
  );
}
