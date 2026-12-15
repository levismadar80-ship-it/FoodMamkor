// @ts-check
"use client";
/**
 * Module:   OrderSheetFullSlot
 * Purpose:  When the buyer taps a time the business's cap per slot has
 *           filled («מלא»), say so and offer the nearest open times as pills,
 *           OpenTable's «other open times» pattern. One tap on an
 *           alternative picks it.
 * Does NOT: decide which slots are full (backend product_order_menu.
 *           open_and_full_slots → menu.full_slots) or show the time row
 *           (OrderSheetSlots.jsx).
 * Related:  components/public/OrderSheetSlots.jsx (SlotChoice) ·
 *           lib/product-orders.js (dayLabel, rangeEnds)
 * History:  MEH-3216 follow-up (creation, 15/12/2026: a full slot used to
 *           vanish from the sheet).
 */

import { useLocale, useTranslations } from "next-intl";

import PillChoice from "@/components/ui/PillChoice";
import { dayLabel, rangeEnds } from "@/lib/product-orders";

/** How many open times are offered in place of a full one. */
export const ALTERNATIVES = 3;

/** @typedef {{ start: string, end: string }} Slot */

/**
 * The open slots nearest in time to a full one, nearest first; a tie goes
 * to the later one (a buyer who wanted 10:00 rather waits than comes early
 * is a guess either way, so later keeps the list stable).
 * @param {Slot[]} open
 * @param {string} wanted the full slot's start
 * @param {number} [count]
 * @returns {Slot[]}
 */
export function nearestOpen(open, wanted, count = ALTERNATIVES) {
  const at = Date.parse(wanted);
  if (Number.isNaN(at)) return [];
  const gap = (/** @type {Slot} */ slot) => Math.abs(Date.parse(slot.start) - at);
  return [...open]
    .filter((slot) => !Number.isNaN(Date.parse(slot.start)))
    .sort((a, b) => gap(a) - gap(b) || Date.parse(b.start) - Date.parse(a.start))
    .slice(0, count)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/**
 * @param {{ open: Slot[], wanted: string, onPick: (start: string) => void }} props
 */
export default function OrderSheetFullSlot({ open, wanted, onPick }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  const near = nearestOpen(open, wanted);
  return (
    <div className="rounded-lg border border-border bg-surface p-3 space-y-2" role="status" data-testid="order-sheet-full">
      {near.length === 0 ? (
        <p className="text-sm text-text" data-testid="order-sheet-full-none">{t("full_none")}</p>
      ) : (
        <PillChoice
          label={t("full_nearest")}
          value=""
          options={near.map((slot) => {
            const ends = rangeEnds(slot.start, slot.end);
            const day = dayLabel(slot.start, locale);
            return { value: slot.start, label: t("slot", { day, ...ends }), ariaLabel: t("slot", { day, ...ends }) };
          })}
          onChange={onPick}
          testId="order-sheet-full-nearest"
        />
      )}
    </div>
  );
}
