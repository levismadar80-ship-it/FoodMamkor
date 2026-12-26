// @ts-check
/**
 * Module:   page-dates
 * Purpose:  The «עודכן» date shown on a page, read from frontend/lib/page-dates.json,
 *           which scripts/page-dates.mjs stamps whenever that page's text changes
 *           (MEH-4459, Sapir 08/12/2026: no hand-written update months).
 * Does NOT: compute the date (the script does, from the text's hash).
 * Related:  scripts/page-dates.mjs, scripts/checks/page-dates-guard.sh,
 *           lib/format-date.js (the month-year format).
 */
import DATES from "./page-dates.json";
import { formatDate } from "./format-date";

/**
 * @param {"about"|"privacy"|"terms"|"terms_business"|"accessibility"} page
 * @param {string} locale
 * @returns {string} e.g. «דצמבר 2026»
 */
export function pageUpdated(page, locale) {
  return formatDate(DATES[page]?.date, locale, "monthYear");
}
