// @ts-check
/**
 * Module: group-buy-deadline
 * Purpose: display a group buy's closing day on the market clock, consistently
 *          across the buyer, business and admin views.
 * Does NOT: decide whether a group is open or parse business form input.
 * Related: dates.js (legacy naive UTC), format-date.js (locale formatting).
 */
import { parseNaiveUtc } from "@/lib/dates";
import { formatEventDate } from "@/lib/format-date";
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
