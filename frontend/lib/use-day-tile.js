// @ts-check
"use client";
/**
 * Module:   use-day-tile
 * Purpose:  A date as an option of <PillChoice layout="strip">: «היום» / «מחר»
 *           / «ג׳» above «16.12», read aloud as the full day. One place, so a
 *           row of dates looks the same in the order window and the dashboard.
 * Does NOT: pick the days or hold the choice (the caller does).
 * Related:  lib/product-orders.js (dayTile, dayLabel) · components/ui/PillChoice.jsx
 *           · __tests__/ChoiceTileOwner.test.js (a row of dates is a strip)
 * History:  MEH-4600 (inside OrderSheetSlots.jsx) · MEH-4821 (moved here)
 */
import { useLocale, useTranslations } from "next-intl";
import { dayLabel, dayTile } from "@/lib/product-orders";
import useIsraelToday from "@/lib/use-israel-today";

/** @returns {(iso: string) => { top: string, label: string, ariaLabel: string }} iso: a time, or a day as "YYYY-MM-DD" */
export default function useDayTile() {
  const locale = useLocale();
  const today = useIsraelToday();
  const t = useTranslations("opening_hours"); // the same «היום» / «מחר» (messages-hygiene)
  return (iso) => {
    // Noon UTC is the same date on the Israel clock, winter and summer.
    const at = iso.length === 10 ? `${iso}T12:00:00Z` : iso;
    const { weekday, date, rel } = dayTile(at, { locale, today });
    // The message is written for mid-sentence («opens tomorrow»); on its own tile
    // it starts with a capital like the «Today» beside it. Hebrew is unchanged.
    const word = rel ? t(rel) : weekday;
    return { top: word.replace(/^./u, (c) => c.toLocaleUpperCase(locale)), label: date, ariaLabel: dayLabel(at, locale) };
  };
}
