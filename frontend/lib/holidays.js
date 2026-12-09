// @ts-check
/**
 * MEH-55: Israel food holiday calendar.
 * Holidays include advance window (21 days before, MEH-4283) and active period.
 * Used by: HomeHolidayShelf (homepage), producer dashboard hint.
 * `color` is read by the dashboard hint only (dashboard/page.js:741); the
 * homepage shelf uses brand tokens (MEH-3993).
 *
 * MEH-1988: "today" comes from lib/israel-date, not the browser clock — see
 * todayMs below. Do NOT reintroduce a local date primitive here.
 *
 * MEH-3017: dates are COMPUTED from the Hebrew calendar (lib/hebrew-holidays),
 * for whichever year is in force — no yearly roll. They used to be a
 * hand-typed 5787 table (MEH-2263) that had to be rolled every spring.
 * Convention: `start` = the eve (erev), `end` = the last festival day, both
 * inclusive. This file is the ONLY holiday source: chips, banners and the
 * dashboard hint import from here (MEH-1889 B) — never a second static list.
 *
 * MEH-2741: each holiday's words (name, tagline, cta, dashboard_hint) live in
 * messages/{he,en}.json under `holidays.<key>`. `searchParams.q` stays Hebrew on
 * purpose — it searches product names the businesses write in Hebrew.
 *
 * MEH-1687 D: `icon` names a Phosphor glyph rendered by components/HolidayIcon
 * (the holiday → icon table lives there). No emoji here — Emoji LOCK.
 *
 * MEH-4351: holidays come in a PACK per region (country), keyed by the codes
 * of lib/site-region.js. A pack is { datesOn, eveDays, meta }: how to compute
 * the dates for a day, how many eve days precede the first festival day, and
 * the icon / category / search term per holiday. The site shows the pack of
 * SITE_REGION; every function below takes an optional region code and
 * defaults to it. "Today" is the region's calendar day, in its time zone.
 * Adding a country: docs/features/holiday-regions.md.
 */
import { calendarDayIn } from "@/lib/israel-date";
import { holidayDatesOn, eveDays as hebrewEveDays } from "@/lib/hebrew-holidays";
import { SITE_REGION, regionTimeZone } from "@/lib/site-region";

// MEH-3017: everything here except the dates. The dates come from
// lib/hebrew-holidays.js, computed from the Hebrew calendar for the year in
// force — nobody types next year's table. Key order = calendar order.
//
// MEH-4051: `categorySlug` = the DB category the homepage holiday shelf lists
// (backend category_slug.NAME_TO_SLUG; the id resolves at runtime against
// GET /categories, like lib/home-categories.js). The free-text `q` matched any
// business whose description mentions the word — a bakery and a vegetable box
// under «שמן זית» (prod, 29/11). Pesach has none: «כשר לפסח» is not a category.
const IL_META = {
  rosh_hashana: { icon: "Jar", searchParams: { q: "דבש" }, categorySlug: "honey", color: "#B45309" },
  sukkot: { icon: "Leaf", searchParams: { q: "פירות" }, categorySlug: "fruit", color: "#15803D" },
  chanuka: { icon: "Flame", searchParams: { q: "שמן זית" }, categorySlug: "oil", color: "#1D4ED8" },
  // MEH-4283: Tu Bishvat is dried fruit and the fruit of the land, not honey.
  // There is no dried-fruit category, so the fruit category comes first and
  // the whole phrase «פירות יבשים» fills the rest (lib/holiday-shelf-rows.js).
  tu_bishvat: { icon: "Tree", searchParams: { q: "פירות יבשים" }, categorySlug: "fruit", color: "#15803D" },
  // MEH-4283: mishloach manot — sweets and chocolate first, then businesses
  // that write «משלוח מנות» word for word.
  purim: { icon: "Gift", searchParams: { q: "משלוח מנות" }, categorySlug: "chocolate", color: "#B45309" },
  pesach: { icon: "Sparkle", searchParams: { q: "כשר לפסח" }, color: "#B45309" }, // amber-700
  shavuot: { icon: "Cheese", searchParams: { q: "גבינות" }, categorySlug: "dairy", color: "#1D4ED8" }, // blue-700
};

/**
 * @typedef {{ icon: string, searchParams: Record<string, string>, categorySlug?: string, color: string }} HolidayMeta
 * @typedef {{
 *   datesOn: (isoDay: string) => Record<string, { start: string, end: string }>,
 *   eveDays: (key: string) => number,
 *   meta: Record<string, HolidayMeta>,
 * }} HolidayPack
 */

/**
 * MEH-4351: region code → holiday pack. Israel: the seven food holidays of
 * the Hebrew calendar (Israel lengths, one festival day). Key order inside a
 * pack's `meta` = calendar order; the admin override list follows it.
 * Holiday keys are unique across packs: they name messages `holidays.<key>`,
 * the admin label holiday_<key> in the admin settings fields, and campaigns' holiday_key.
 * @type {Record<string, HolidayPack>}
 */
export const HOLIDAY_PACKS = {
  IL: { datesOn: holidayDatesOn, eveDays: hebrewEveDays, meta: IL_META },
};

/**
 * The pack of a region, or null for a region with none (no holidays shown).
 * @param {string} [region]
 * @returns {HolidayPack | null}
 */
function holidayPack(region = SITE_REGION) {
  return HOLIDAY_PACKS[region] ?? null;
}

/**
 * Today's calendar day in a region ("YYYY-MM-DD"), on its own clock.
 * MEH-1988: for Israel this is exactly israelToday(), not the browser's day.
 * A region with no known time zone falls back to the site's clock.
 * @param {string} [region]
 * @param {Date} [now]
 */
export function regionToday(region = SITE_REGION, now = new Date()) {
  return calendarDayIn(regionTimeZone(region) ?? regionTimeZone(SITE_REGION) ?? "UTC", now);
}

/**
 * The holiday table in force on a region's day ("YYYY-MM-DD"). For Israel:
 * the seven holidays of the current Hebrew year until its Shavuot is over,
 * then the next year's. Same shape the hand-typed table had: { key: { icon,
 * start, end, searchParams, color } }. Empty when the runtime has no Hebrew
 * calendar, or the region has no pack.
 * @param {string} [isoDay] defaults to today in the region
 * @param {string} [region]
 */
export function holidaysOn(isoDay, region = SITE_REGION) {
  const pack = holidayPack(region);
  if (!pack) return {};
  const dates = pack.datesOn(isoDay ?? regionToday(region));
  /** @type {Record<string, HolidayMeta & { start: string, end: string }>} */
  const out = {};
  for (const [key, meta] of Object.entries(pack.meta)) {
    if (dates[key]) out[key] = { ...meta, ...dates[key] };
  }
  return out;
}

// Keys, icons and colours of the SITE's pack only — NO dates, and no
// computation at import (a date snapshot taken at import goes stale across
// Shavuot, and costs a cold scan on every page load). Anything that needs
// dates calls holidaysOn(day).
export const HOLIDAYS = HOLIDAY_PACKS[SITE_REGION]?.meta ?? {};

/**
 * Days from a holiday's `start` (its eve) to its first festival day, from
 * the pack that holds the key; 0 for an unknown key.
 * @param {string} key
 * @param {string} [region]
 */
export function holidayEveDays(key, region = SITE_REGION) {
  const pack = holidayPack(region);
  // `|| 0`: a rule with no eve gives -0, and -0 is not 0 to Object.is.
  return pack && pack.meta[key] ? pack.eveDays(key) || 0 : 0;
}

// MEH-4283: the shelf opens three weeks ahead — when people start shopping
// for the holiday and searching for it. The owner's hint opens a week before
// that, so a business can add its holiday products before customers look.
// Windows never overlap in practice except Rosh Hashana → Sukkot, where the
// key order (calendar order) shows Rosh Hashana until it ends.
const BANNER_ADVANCE_DAYS = 21;
const DASHBOARD_ADVANCE_DAYS = 28;

function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

// MEH-1988: "today" is the region's calendar day (Israel's, for the site),
// not the browser's.
//
// The holiday windows below are Israeli dates, so a viewer in a timezone whose
// calendar day differs from Israel's saw a banner appear or disappear up to a
// day off. Not the MEH-1983 defect — nothing here is compared against the
// server, so it could never offer a date the backend rejects — consistency
// rather than correctness, which is why this is a small change and not a fix.
//
// Routed through `parseLocalDate` ON PURPOSE: it is the same constructor the
// holiday `start`/`end` go through two lines below, so both sides of every
// comparison are built identically and only WHICH day counts as today moves.
// Reading `israelToday()` into a Date some other way would put the two sides
// on different constructions, which is a subtler bug than the one being fixed.
function todayMs(ref = new Date(), region = SITE_REGION) {
  return parseLocalDate(regionToday(region, ref)).getTime();
}

/**
 * Returns the active or upcoming holiday for the given date.
 * Pass overrideKey to force a specific holiday (admin testing); a key that is
 * not in the region's pack is ignored.
 * @param {string | null} [overrideKey]
 * @param {Date} [today]
 * @param {string} [region] MEH-4351, defaults to the site's
 */
export function getActiveHoliday(overrideKey = null, today = new Date(), region = SITE_REGION) {
  const table = holidaysOn(regionToday(region, today), region);
  if (overrideKey && table[overrideKey]) {
    return { ...table[overrideKey], key: overrideKey, upcoming: false };
  }

  const now = todayMs(today, region);
  const advance = BANNER_ADVANCE_DAYS * 86400000;

  for (const [key, holiday] of Object.entries(table)) {
    const start = parseLocalDate(holiday.start).getTime();
    const end = parseLocalDate(holiday.end).getTime() + 86400000; // inclusive
    if (now >= start - advance && now < end) {
      return { ...holiday, key, upcoming: now < start };
    }
  }
  return null;
}

/**
 * Returns the next upcoming holiday within advanceDays, for the dashboard hint.
 * Also returns daysUntil (negative = already active).
 */
export function getUpcomingHoliday(advanceDays = DASHBOARD_ADVANCE_DAYS, today = new Date(), region = SITE_REGION) {
  const now = todayMs(today, region);
  const advance = advanceDays * 86400000;

  for (const [key, holiday] of Object.entries(holidaysOn(regionToday(region, today), region))) {
    const start = parseLocalDate(holiday.start).getTime();
    const end = parseLocalDate(holiday.end).getTime() + 86400000;
    if (now >= start - advance && now < end) {
      const daysUntil = Math.ceil((start - now) / 86400000);
      return { ...holiday, key, upcoming: now < start, daysUntil };
    }
  }
  return null;
}
