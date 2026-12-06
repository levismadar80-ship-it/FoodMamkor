// @ts-check
/**
 * Module:   site-region
 * Purpose:  The one place that says which country (market) this site serves,
 *           and that country's clock. Everything regional (the holiday pack
 *           today; currency or rest days later) is keyed by this code.
 * Touches:  nothing — constants and a pure lookup.
 * Does NOT: guess the visitor's country. Holidays follow the market the
 *           businesses are in, not where the visitor happens to be: an
 *           Israeli abroad still shops from Israeli businesses. This is the
 *           big-calendar pattern too (Google Calendar «Regional holidays»,
 *           Apple Calendar's Region setting, Shopify Markets): the region is a
 *           setting, and an IP lookup is at most a suggestion to change it.
 * Related:  lib/holidays.js (HOLIDAY_PACKS, keyed by the same codes),
 *           lib/israel-date.js (calendarDayIn — the clock primitive),
 *           docs/features/holiday-regions.md (how to add a country).
 * History:  MEH-4351 (creation, 06/12/2026).
 *
 * A code constant on purpose, not an env var: a new env var waits for Sapir's
 * approval (workflow regression rule 8). A second deployment in another
 * country changes SITE_REGION here, or this line becomes an env read once one
 * is approved.
 */

/**
 * ISO 3166-1 alpha-2 code → the region's settings.
 * @type {Record<string, { timeZone: string }>}
 */
export const REGIONS = {
  // guard-ok: a zone name in the region table, not a formatter; the date is calendarDayIn (lib/israel-date.js).
  IL: { timeZone: "Asia/Jerusalem" },
};

/** The market this site serves. */
export const SITE_REGION = "IL";

/**
 * The IANA time zone of a region, or null for an unknown code.
 * @param {string} [code]
 * @returns {string | null}
 */
export function regionTimeZone(code = SITE_REGION) {
  return REGIONS[code]?.timeZone ?? null;
}
