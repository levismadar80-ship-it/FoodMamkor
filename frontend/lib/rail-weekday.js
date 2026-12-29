// @ts-check
/**
 * The weekday style of a list row's narrow date rail: «Wednesday» is wider than
 * the rail and runs into the title, «יום רביעי» fits.
 * @param {string} locale
 * @returns {"long" | "short"}
 */
export function railWeekday(locale) {
  return locale === "he" ? "long" : "short";
}
