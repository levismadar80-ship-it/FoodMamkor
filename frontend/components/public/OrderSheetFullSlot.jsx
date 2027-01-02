// @ts-check
"use client";
/**
 * Module:   OrderSheetFullSlot
 * Purpose:  When the buyer taps a time the business's cap per slot has
 *           filled («מלא»), say so and offer the nearest open times on other
 *           days as pills, OpenTable's «other open times» pattern. One tap
 *           on an alternative picks it. Under them, «לעדכן אותי במייל אם
 *           יתפנה» (OrderSheetSlotAlert.jsx).
 * Does NOT: decide which slots are full (backend product_order_menu.
 *           open_and_full_slots → menu.full_slots) or show the time row
 *           (OrderSheetSlots.jsx).
 * Related:  components/public/OrderSheetSlots.jsx (SlotChoice) ·
 *           lib/product-orders.js (dayLabel, rangeEnds)
 * History:  MEH-3216 follow-up (creation, 15/12/2026: a full slot used to
 *           vanish from the sheet).
 */

import { useEffect, useRef } from "react";
import { useLocale, useTranslations } from "next-intl";

import OrderSheetSlotAlert from "@/components/public/OrderSheetSlotAlert";
import PillChoice from "@/components/ui/PillChoice";
import Box from "@/components/ui/Box";
import { dayLabel, israelDay, rangeEnds } from "@/lib/product-orders";
import useDayTile from "@/lib/use-day-tile";

/** How many open times are offered in place of a full one. */
const ALTERNATIVES = 3;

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
 * The times of the day in view are already in the row above, so the block
 * offers only other days, each day's name said once (MEH-3216 follow-up:
 * the first draft listed «יום חמישי 17.12» three times over times the row
 * already showed).
 * `alert`: the full slot and its business, for «לעדכן אותי במייל אם יתפנה»
 * (none in the owner's preview).
 * `wholeDay`: a day-only business (MEH-4012) whose day is full: the
 * alternatives are days, named by the day alone.
 * @param {{ open: Slot[], wanted: string, onPick: (start: string) => void, wholeDay?: boolean, alert?: { producerId: string, slot: import("@/components/public/OrderSheetSlotAlert").SlotRef } }} props
 */
export default function OrderSheetFullSlot({ open, wanted, onPick, wholeDay = false, alert }) {
  const t = useTranslations("producer.detail.order_sheet");
  const locale = useLocale();
  const tile = useDayTile();
  const day = israelDay(wanted);
  const sameDay = open.some((slot) => israelDay(slot.start) === day);
  const near = nearestOpen(open.filter((slot) => israelDay(slot.start) !== day), wanted);
  // MEH-4467: it opens under the whole time grid, below the fold on a phone.
  // No smooth scroll, so nothing to switch off for reduced motion.
  const box = useRef(/** @type {HTMLDivElement | null} */ (null));
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "center" });
  }, [wanted]);
  return (
    <Box tone="white" corner="card" ref={box} className="p-3 space-y-2" role="status" data-testid="order-sheet-full">
      {near.length > 0 ? (
        <PillChoice
          label={t(wholeDay ? "full_day_other_days" : "full_other_days")}
          value=""
          options={near.map((slot) => {
            const ends = rangeEnds(slot.start, slot.end);
            const name = dayLabel(slot.start, locale);
            if (wholeDay) return { value: slot.start, ...tile(slot.start) };
            return { value: slot.start, group: name, label: t("slot_time", ends), ariaLabel: t("slot", { day: name, ...ends }) };
          })}
          onChange={onPick}
          layout={wholeDay ? "strip" : "grid"}
          testId="order-sheet-full-nearest"
        />
      ) : (
        <p className="text-sm text-text" data-testid="order-sheet-full-none">{t(wholeDay ? "full_day_none" : sameDay ? "full_same_day" : "full_none")}</p>
      )}
      {alert && <OrderSheetSlotAlert producerId={alert.producerId} slot={alert.slot} />}
    </Box>
  );
}
