// @ts-check
/**
 * Module:   holiday-pages
 * Purpose:  Single owner of the holiday pages (MEH-4283 · MEH-4285): holiday
 *           key → English slug → page path, and the count below which a page
 *           is kept out of Google. Read by the route
 *           (app/[locale]/producers/holiday/[holidaySlug]), middleware.js and
 *           sitemap.js.
 * Touches:  nothing — pure data + pure helpers, no React, no fetch.
 * Does NOT: hold dates, icons or categories (lib/holidays.js is the only
 *           holiday source, MEH-1889 B) nor any words (messages/*.json
 *           `holidays.<key>` and `holiday_pages`).
 * Related:  lib/diet-pages.js (the template: static segment under /producers
 *           and a runtime data gate; there a thin page is a 404, here it is
 *           noindex, because a holiday page lives all year at one URL).
 * History:  MEH-4285 (creation, 04/12/2026).
 */
import { HOLIDAYS, holidaysOn, holidayEveDays } from "@/lib/holidays";
import { addDays } from "@/lib/order-date";

/**
 * Below this many businesses in the holiday's category the page still renders
 * (an empty state at 0, the cards at 1–2) but is `noindex` and left out of the
 * sitemap: a page of one or two businesses is a thin page to Google
 * (MEH-1935). Same number as the homepage holiday shelf
 * (HomeSeasonalNow SEASONAL_MIN_PRODUCERS). The page is never a 404 for a
 * known holiday, so the URL keeps its links between seasons.
 */
export const HOLIDAY_PAGE_MIN = 3;

/** URL segment per holiday key. English, per the project-wide route rule. */
// DO NOT put a year in a slug — one URL per holiday, every year (MEH-4285).
const SLUGS = /** @type {Record<string, string>} */ ({
  rosh_hashana: "rosh-hashana",
  sukkot: "sukkot",
  chanuka: "hanukkah",
  tu_bishvat: "tu-bishvat",
  purim: "purim",
  pesach: "pesach",
  shavuot: "shavuot",
});

/**
 * The holidays that can have a page: those with a category to list. Pesach
 * has none («כשר לפסח» is not a category, lib/holidays.js), so it has no page.
 * Same URL every year, never a year in it: one URL gathers the links and the
 * ranking from one season to the next (Google's guidance on seasonal pages).
 */
export function holidayPages() {
  // A function, not a module-level array: the homepage shelf imports this
  // module only for holidayPageFor(), and must not read the table at import.
  return Object.entries(HOLIDAYS)
    .filter(([key, h]) => SLUGS[key] && h.categorySlug)
    .map(([key, h]) => ({ key, slug: SLUGS[key], categorySlug: /** @type {string} */ (h.categorySlug) }));
}

/** @param {string} slug */
export function holidayPagePath(slug) {
  return `/producers/holiday/${slug}`;
}

/**
 * The page path of a holiday key whose rows come from its category, or null
 * for a key with no slug. Reads only the slug map, never the holiday table.
 * @param {string} key
 */
export function holidayPageHref(key) {
  return SLUGS[key] ? holidayPagePath(SLUGS[key]) : null;
}

/**
 * Config lookup. Null for an unknown slug — never throws.
 * @param {string} slug
 */
export function getHolidayPage(slug) {
  return holidayPages().find((p) => p.slug === slug) ?? null;
}

/**
 * The first FESTIVAL day of the holiday's next occurrence (the day after the
 * eve for Rosh Hashana, Sukkot and Shavuot), counted as "this year's" while
 * the holiday (eve included) is still on. After it ends, the table in force
 * (lib/holidays.js) keeps this year's dates until Shavuot, so the next one is
 * read from the table that starts the day after Shavuot.
 * @param {string} key @param {string} today Israel day "YYYY-MM-DD"
 * @returns {string | null}
 */
export function nextHolidayDay(key, today) {
  const table = holidaysOn(today);
  const h = table[key];
  let start = h && h.end >= today ? h.start : null;
  if (!start) {
    const shavuotEnd = table.shavuot?.end;
    if (!shavuotEnd) return null;
    start = holidaysOn(addDays(shavuotEnd, 1))[key]?.start ?? null;
  }
  return start ? addDays(start, holidayEveDays(key)) : null;
}

/**
 * Every holiday of the site's region with its next festival day, nearest first
 * (MEH-4406, the season hub's list). `href` is null for a holiday with no page
 * (Pesach): the list still names it and its date, with nothing to press. A
 * holiday whose next day is unknown is left out.
 * @param {string} today Israel day "YYYY-MM-DD"
 */
export function holidaysByNextDate(today) {
  const withPage = new Set(holidayPages().map((p) => p.key));
  return Object.keys(HOLIDAYS)
    .map((key) => ({ key, href: withPage.has(key) ? holidayPageHref(key) : null, day: nextHolidayDay(key, today) }))
    .filter((h) => h.day)
    .sort((a, b) => String(a.day).localeCompare(String(b.day)));
}
