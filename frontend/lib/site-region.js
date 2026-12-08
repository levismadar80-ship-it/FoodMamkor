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
 * @typedef {object} Region
 * @property {string} timeZone IANA zone
 * @property {string} currency ISO 4217; money is stored in its minor unit
 * @property {string} currencySymbol
 * @property {string} phoneCountryCode E.164 calling code, digits only
 * @property {string} geocodeCountry ISO 3166-1 alpha-2, lower case (Nominatim countrycodes)
 * @property {string} locale BCP 47, for number and date formatting
 * @property {number[]} weekend the days nobody works, as `Date#getDay()` numbers (Sunday = 0)
 * @property {{ center: [number, number], zoom: number, homeCenter: [number, number] }} map
 *   where a map opens before it knows any marker: `center`/`zoom` for /map, `homeCenter` for the
 *   home page's mini map (both zoom `zoom`)
 * @property {string} siteDomain the production host, without scheme
 */

/**
 * ISO 3166-1 alpha-2 code → the region's settings.
 * MEH-4444: the same values as backend/app/market.py (MARKETS); held equal by
 * backend tests/test_meh4444_market.py.
 * @type {Record<string, Region>}
 */
export const REGIONS = {
  IL: {
    // guard-ok: a zone name in the region table, not a formatter; the date is calendarDayIn (lib/israel-date.js).
    timeZone: "Asia/Jerusalem",
    currency: "ILS",
    currencySymbol: "₪",
    phoneCountryCode: "972",
    geocodeCountry: "il",
    locale: "he-IL",
    // Friday and Saturday. Business days, «this weekend» and the no-send days follow it.
    weekend: [5, 6],
    // MEH-932 producer band for /map; the home page's mini map keeps its own Tel Aviv frame (MEH-939).
    map: { center: [32.4, 34.95], zoom: 8, homeCenter: [32.0853, 34.7818] },
    siteDomain: "mehamakor.co.il",
  },
};

/** The market this site serves. */
export const SITE_REGION = "IL";

/**
 * MEH-4444: the settings of the market this site serves. Read a market value
 * from here; a literal (a zone, a currency, a calling code) anywhere else is
 * counted by scripts/checks/market-hardcode-guard.sh.
 * @type {Region}
 */
export const MARKET = REGIONS[SITE_REGION];

/** The market's IANA time zone, for `Intl.DateTimeFormat({ timeZone })`. */
export const MARKET_TIME_ZONE = MARKET.timeZone;

/**
 * The IANA time zone of a region, or null for an unknown code.
 * @param {string} [code]
 * @returns {string | null}
 */
export function regionTimeZone(code = SITE_REGION) {
  return REGIONS[code]?.timeZone ?? null;
}
