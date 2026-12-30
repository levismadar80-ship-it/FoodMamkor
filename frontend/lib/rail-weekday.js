// @ts-check
/**
 * Module:       lib/rail-weekday
 * Purpose:      One answer to «long or short weekday» for the lists with a date
 *               rail (events, experiences, group buys), so they cannot drift apart.
 * Does NOT:     format the date.
 * Related:      ../i18n/languages
 * History:      MEH-4406 (29/12/2026).
 */

import { isDefaultLocale } from "@/i18n/languages";

/**
 * The weekday style of a list row's narrow date rail: «Wednesday» is wider than
 * the rail and runs into the title, «יום רביעי» fits.
 * @param {string} locale
 * @returns {"long" | "short"}
 */
export function railWeekday(locale) {
  return isDefaultLocale(locale) ? "long" : "short";
}
