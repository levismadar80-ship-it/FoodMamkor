// @ts-check
"use client";
/**
 * Module:   OrderSheetSlots
 * Purpose:  When to collect, in two taps: first the day (a row of day pills,
 *           seven shown, «ימים נוספים» for the rest), then the times of that
 *           day. A single day skips the day row and shows its times under the
 *           day's name. Below the times, «צריכים שעה אחרת?» opens the note
 *           with an opener, for a customer none of the times suits.
 * Does NOT: decide which slots exist (lib/order-sheet.js), hold the form
 *           (OrderSheet.jsx), or let an order go without a slot: the link only
 *           adds a note (dropping the slot requirement is MEH-4012).
 * Related:  components/ui/PillChoice.jsx · components/public/OrderSheetChoices.jsx (NoteField) ·
 *           lib/product-orders.js (dayLabel, israelDay, rangeEnds)
 * History:  MEH-4010 (creation; replaced one long list of «day, from–until»
 *           buttons and «מועדים נוספים»); MEH-4012 (`dayOnly`: a day, the hour
 *           agreed with the business); MEH-4600 (the days as one row of
 *           compact tiles, weekday above the date, so the times stay in view
 *           on a phone; seven days over four rows of pills before)
 */

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";

import PillChoice from "@/components/ui/PillChoice";
import Button from "@/components/ui/Button";
import { dayLabel, dayTile, israelDay, rangeEnds } from "@/lib/product-orders";

// A week of days in view; more behind «ימים נוספים».
const DAYS_SHOWN = 7;

/** @typedef {{ start: string, end: string }} Slot */

/**
 * The slots' days in order, each with its slots.
 * @param {Slot[]} slots
 * @returns {{ key: string, slots: Slot[] }[]}
 */
function slotDays(slots) {
  /** @type {Map<string, Slot[]>} */
  const days = new Map();
  for (const slot of slots) {
    const key = israelDay(slot.start) ?? slot.start;
    days.set(key, [...(days.get(key) ?? []), slot]);
  }
  return [...days].map(([key, list]) => ({ key, slots: list }));
}

/**
 * @param {{ slots: Slot[], value: string, onChange: (v: string) => void, onOtherTime: () => void, dayOnly?: boolean }} props
 *   onChange: "" when a new day is picked that has more than one time.
 *   dayOnly: the business takes a day and agrees the hour (MEH-4012): the
 *   day row is always shown, under «באיזה יום?», and a day with one slot
 *   needs no time row.
 */
export function SlotChoice({ slots, value, onChange, onOtherTime, dayOnly = false }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tDay = useTranslations("opening_hours"); // the same «היום» / «מחר» (messages-hygiene)
  const locale = useLocale();
  const days = slotDays(slots);
  const valueDay = value ? israelDay(value) : null;
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const [allDays, setAllDays] = useState(false);
  // The day in view: the picked slot's, else the one she tapped, else the first.
  const dayKey = [valueDay, picked].find((key) => key && days.some((d) => d.key === key)) ?? days[0]?.key;
  const day = days.find((d) => d.key === dayKey) ?? days[0];
  if (!day) return null;
  const at = days.indexOf(day);
  const shownDays = allDays || days.length <= DAYS_SHOWN || at >= DAYS_SHOWN ? days : days.slice(0, DAYS_SHOWN);
  const pickDay = (/** @type {string} */ key) => {
    setPicked(key);
    const next = days.find((d) => d.key === key);
    // One time that day: that's her slot. Several: she picks one.
    if (key !== valueDay) onChange(next?.slots.length === 1 ? next.slots[0].start : "");
  };
  const name = (/** @type {Slot} */ slot) => dayLabel(slot.start, locale);
  // MEH-4600: «היום» / «מחר» / «ג׳» above «16.12»; the full day is the tile's name.
  const tile = (/** @type {Slot} */ slot) => {
    const { weekday, date, rel } = dayTile(slot.start, { locale });
    return { top: rel ? tDay(rel) : weekday, label: date, ariaLabel: name(slot) };
  };
  const one = days.length === 1 && !dayOnly;
  const timesShown = !dayOnly || day.slots.length > 1;
  return (
    <div className="space-y-3">
      {!one && (
        <div>
          <PillChoice
            label={t("day")}
            // MEH-4012: with no time row a day reads as chosen only once it is.
            value={dayOnly ? (valueDay ?? picked ?? "") : day.key}
            options={shownDays.map((d) => ({ value: d.key, ...tile(d.slots[0]) }))}
            onChange={pickDay}
            layout="strip"
            testId="order-sheet-day"
            focusAt={allDays && at < DAYS_SHOWN ? DAYS_SHOWN : -1}
            required
          />
          {shownDays.length < days.length && (
            <Button variant="text" size="sm" onClick={() => setAllDays(true)} className="mt-1 underline" data-testid="order-sheet-more-days">
              {t("more_days")}
            </Button>
          )}
        </div>
      )}
      {dayOnly && (
        <p className="text-sm text-fg-muted" data-testid="order-sheet-day-only-hint">{t("day_only_hint")}</p>
      )}
      {timesShown && <PillChoice
        label={one ? t("when") : t("time")}
        value={value}
        options={day.slots.map((slot) => {
          const ends = rangeEnds(slot.start, slot.end);
          // MEH-4004: the full «day, from–until» stays the button's name.
          return { value: slot.start, group: one ? name(slot) : undefined, label: t("slot_time", ends), ariaLabel: t("slot", { day: name(slot), ...ends }) };
        })}
        onChange={onChange}
        testId="order-sheet-slot"
        layout="grid"
        required
      />}
      {!dayOnly && (
        <Button variant="text" size="sm" onClick={onOtherTime} className="underline" data-testid="order-sheet-other-time">
          {t("other_time")}
        </Button>
      )}
    </div>
  );
}
