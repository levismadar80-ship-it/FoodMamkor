// @ts-check
/**
 * Module:   delivery-days
 * Purpose:  The canonical delivery-day vocabulary — bare Hebrew day names, the
 *           exact values the backend whitelist accepts on DeliveryArea writes.
 *           Also names a stored day in the page's language (deliveryDayText, daysText)
 *           and tells a week day from an old free text (areWeekDays).
 * Does NOT: validate — the backend DeliveryDayField is the authority; this is
 *           its frontend mirror so selects offer only storable values.
 * Related:  backend/app/schemas/schemas.py (DELIVERY_DAYS + DeliveryDayField —
 *           keep byte-identical), app/[locale]/producer/dashboard/edit/cards.jsx
 *           (DeliveryCard day select).
 * History:  MEH-1644 — structured delivery-day capture.
 */

// backend/app/schemas/schemas.py DELIVERY_DAYS via lib/server-constants.json — same order (sun→sat),
// same bare form (no "יום" prefix; composes with "יוצאים בימי {day}").
import SHARED from "@/lib/server-constants.json";
import { dateTimeFormat, listFormat } from "@/lib/intl-cache";
import { isDefaultLocale } from "../i18n/languages.js";

export const DELIVERY_DAYS = SHARED.delivery_days;

/** 1 January 2023, a Sunday: the first of DELIVERY_DAYS. */
const A_SUNDAY = Date.parse("2023-01-01T00:00:00Z");
const DAY_MS = 86_400_000;

/**
 * One stored day as the page's language says it. Hebrew reads as stored; in
 * another language a known day is named («שני» → "Monday"), and text that is
 * not a day name stays as it is.
 * @param {string} day
 * @param {string} locale
 */
export function deliveryDayText(day, locale) {
  const index = DELIVERY_DAYS.indexOf(day);
  if (isDefaultLocale(locale) || index === -1) return day;
  return dateTimeFormat(locale, { weekday: "long", timeZone: "UTC" }).format(A_SUNDAY + index * DAY_MS);
}

// «ראשון», and what an old area may hold as one text: «א׳», «ראשון וחמישי», «א-ה».
// Word by word: one pattern over the whole text backtracks (detect-unsafe-regex).
const DAY_NAME = /^ו?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|[א-ו]['׳]?)$/;
const DAY_GAP = /[\s,–-]+/;

/** @param {string} day names only, a separator after each, none before the first */
const onlyDayNames = (day) => {
  const words = day.split(DAY_GAP);
  if (words.at(-1) === "") words.pop(); // a separator may end the text
  return words.length > 0 && words.every((word) => DAY_NAME.test(word));
};

/**
 * Do these read right after «ימי» or «ביום»? Old free text («כל יום») does not.
 * @param {string[]} days
 */
export function areWeekDays(days) {
  return days.every(onlyDayNames);
}

/** «שני וחמישי» · "Monday and Thursday". @param {string[]} days @param {string} locale */
export function daysText(days, locale) {
  return listFormat(locale, { style: "long", type: "conjunction" }).format(days.map((day) => deliveryDayText(day, locale)));
}
