// @ts-check
/**
 * Module: group-buy-deadline
 * Purpose: display a group buy's closing day on the market clock, and count the
 *          days left to it, consistently across the buyer, business and admin views.
 * Does NOT: decide whether a group is open or parse business form input.
 * Related: dates.js (legacy naive UTC), format-date.js (locale formatting).
 */
import { parseNaiveUtc } from "@/lib/dates";
import { formatEventDate } from "@/lib/format-date";
import { railWeekday } from "@/lib/rail-weekday";
import { MARKET_TIME_ZONE } from "@/lib/site-region";

/**
 * @param {string | null | undefined} value API deadline, with or without its UTC suffix.
 * @param {string} locale
 * @param {"long" | "numeric"} [month]
 */
export function formatGroupBuyDeadline(value, locale, month = "numeric") {
  return formatEventDate(parseNaiveUtc(value) ?? "", locale, {
    day: "numeric",
    month,
    year: "numeric",
    // guard-ok: the configured display zone, not a clock read.
    timeZone: MARKET_TIME_ZONE,
  });
}

/**
 * The closing day in parts, for the date rail of a list row.
 * @param {string | null | undefined} value
 * @param {string} locale
 */
export function groupBuyDeadlineParts(value, locale) {
  const at = parseNaiveUtc(value) ?? "";
  // guard-ok: the configured display zone, not a clock read.
  const part = (/** @type {Intl.DateTimeFormatOptions} */ options) => formatEventDate(at, locale, { ...options, timeZone: MARKET_TIME_ZONE });
  return { day: part({ day: "2-digit" }), weekday: part({ weekday: railWeekday(locale) }), month: part({ month: "long" }) };
}

const DAY_MS = 86400000;

/**
 * Whole days left to join, rounded up; 0 once the deadline has passed or when
 * the group carries no readable deadline.
 * @param {string | null | undefined} deadline API deadline, naive UTC (MEH-3219 B13).
 * @param {number} nowMs the caller's `useNow()`, never the clock while rendering (MEH-3987).
 * @returns {number}
 */
export function groupBuyDaysLeft(deadline, nowMs) {
  const deadlineMs = parseNaiveUtc(deadline)?.getTime() ?? Number.NaN;
  return Number.isFinite(deadlineMs) ? Math.max(0, Math.ceil((deadlineMs - nowMs) / DAY_MS)) : 0;
}
