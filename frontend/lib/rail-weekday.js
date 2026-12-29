// @ts-check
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
