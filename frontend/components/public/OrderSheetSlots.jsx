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
 *           A time her cap per slot has filled shows as «מלא»; a tap on it
 *           offers the nearest open times (OrderSheetFullSlot.jsx).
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
import OrderSheetFullSlot from "@/components/public/OrderSheetFullSlot";
import { dayLabel, dayTile, israelDay, rangeEnds } from "@/lib/product-orders";
import useIsraelToday from "@/lib/use-israel-today";

// A week of days in view; more behind «ימים נוספים».
const DAYS_SHOWN = 7;

/** @typedef {{ start: string, end: string, full?: boolean, fulfilment?: string, location_id?: string | null, zone_name?: string | null }} Slot */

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
 * The open slots and the full ones in one list by time, a full one marked;
 * a full start that is also open (another place) is left out.
 * @param {Slot[]} open @param {Slot[]} full
 * @returns {Slot[]}
 */
export function withFull(open, full) {
  const starts = new Set(open.map((slot) => slot.start));
  const marked = full.filter((slot) => !starts.has(slot.start)).map((slot) => ({ ...slot, full: true }));
  return [...open, ...marked].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

/** The full slot she tapped, as the server names it. @param {Slot[]} daySlots @param {string} start */
function alertRef(daySlots, start) {
  const slot = daySlots.find((s) => s.start === start);
  return { start, fulfilment: slot?.fulfilment ?? "", location_id: slot?.location_id, zone_name: slot?.zone_name };
}

/**
 * @param {{ slots: Slot[], value: string, onChange: (v: string) => void, onOtherTime?: () => void, dayOnly?: boolean, dayHint?: string, full?: Slot[], producerId?: string }} props
 *   producerId: for «לעדכן אותי במייל אם יתפנה» on a full time; none in the
 *   owner's preview.
 *   onChange: "" when a new day is picked that has more than one time.
 *   onOtherTime: left out where there is no note to write in.
 *   dayHint: what the line under the days says, instead of «the hour is agreed
 *   later» (an order whose hour was already agreed, MEH-4467).
 *   dayOnly: the business takes a day and agrees the hour (MEH-4012): the
 *   day row is always shown, under «באיזה יום?», and a day with one slot
 *   needs no time row.
 */
export function SlotChoice({ slots, value, onChange, onOtherTime, dayOnly = false, dayHint, full = [], producerId }) {
  const t = useTranslations("producer.detail.order_sheet");
  const tDay = useTranslations("opening_hours"); // the same «היום» / «מחר» (messages-hygiene)
  const locale = useLocale();
  const today = useIsraelToday();
  // MEH-3216 follow-up: full times stay in the row, marked «מלא»; a day whose
  // every time is full is marked on the day row too (a day-only business, 15/12).
  const days = slotDays(withFull(slots, full));
  const dayFull = (/** @type {{ slots: Slot[] }} */ d) => d.slots.every((slot) => slot.full);
  const valueDay = value ? israelDay(value) : null;
  const [picked, setPicked] = useState(/** @type {string | null} */ (null));
  const [allDays, setAllDays] = useState(false);
  // The full time she tapped: the nearest open times show under the row.
  const [wanted, setWanted] = useState(/** @type {string | null} */ (null));
  const firstOpen = days.find((d) => d.slots.some((slot) => !slot.full))?.key;
  // The day in view: the picked slot's, else the one she tapped, else the
  // first with an open time.
  const dayKey = [valueDay, picked].find((key) => key && days.some((d) => d.key === key)) ?? firstOpen ?? days[0]?.key;
  const day = days.find((d) => d.key === dayKey) ?? days[0];
  if (!day) return null;
  const at = days.indexOf(day);
  const shownDays = allDays || days.length <= DAYS_SHOWN || at >= DAYS_SHOWN ? days : days.slice(0, DAYS_SHOWN);
  const pickDay = (/** @type {string} */ key) => {
    setPicked(key);
    setWanted(null);
    const next = days.find((d) => d.key === key);
    // A day-only business has no time row: a full day offers other days here.
    if (dayOnly && next && dayFull(next)) setWanted(next.slots[0].start);
    // One time that day: that's her slot. Several, or a full one: she picks.
    if (key !== valueDay) onChange(next?.slots.length === 1 && !next.slots[0].full ? next.slots[0].start : "");
  };
  const pickTime = (/** @type {string} */ start) => {
    const slot = day.slots.find((s) => s.start === start);
    setWanted(slot?.full ? start : null);
    if (!slot?.full) onChange(start);
  };
  const pickNearest = (/** @type {string} */ start) => {
    setWanted(null);
    setPicked(israelDay(start));
    onChange(start);
  };
  const name = (/** @type {Slot} */ slot) => dayLabel(slot.start, locale);
  // MEH-4600: «היום» / «מחר» / «ג׳» above «16.12»; the full day is the tile's name.
  const tile = (/** @type {Slot} */ slot) => {
    const { weekday, date, rel } = dayTile(slot.start, { locale, today });
    // The message is written for mid-sentence («opens tomorrow»); on its own tile
    // it starts with a capital like the «Today» beside it. Hebrew is unchanged.
    const word = rel ? tDay(rel) : weekday;
    return { top: word.replace(/^./u, (c) => c.toLocaleUpperCase(locale)), label: date, ariaLabel: name(slot) };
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
            options={shownDays.map((d) => ({
              value: d.key,
              ...tile(d.slots[0]),
              // A day whose every time is full is marked on the day row too.
              ...(dayFull(d) ? { top: t("day_full_short"), ariaLabel: t("day_full", { day: name(d.slots[0]) }), muted: true } : {}),
            }))}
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
      {/* A full day has no hour to agree on: the block below says so. */}
      {dayOnly && !(day && dayFull(day)) && (
        <p className="text-sm text-fg-muted" data-testid="order-sheet-day-only-hint">{dayHint ?? t("day_only_hint")}</p>
      )}
      {timesShown && <PillChoice
        label={one ? t("when") : t("time")}
        value={value}
        options={day.slots.map((slot) => {
          const ends = rangeEnds(slot.start, slot.end);
          // MEH-4004: the full «day, from–until» stays the button's name.
          const label = t("slot_time", ends);
          const sub = slot.full ? t("day_full_short") : undefined;
          return { value: slot.start, group: one ? name(slot) : undefined, label, sub, ariaLabel: t(slot.full ? "slot_full" : "slot", { day: name(slot), ...ends }), muted: slot.full };
        })}
        onChange={pickTime}
        testId="order-sheet-slot"
        layout="grid"
        required
      />}
      {wanted && day.slots.some((slot) => slot.start === wanted && slot.full) && (
        <OrderSheetFullSlot
          open={slots}
          wanted={wanted}
          onPick={pickNearest}
          wholeDay={dayOnly && dayFull(day)}
          alert={producerId ? { producerId, slot: alertRef(day.slots, wanted) } : undefined}
        />
      )}
      {!dayOnly && onOtherTime && (
        <Button variant="text" size="sm" onClick={onOtherTime} className="underline" data-testid="order-sheet-other-time">
          {t("other_time")}
        </Button>
      )}
    </div>
  );
}
