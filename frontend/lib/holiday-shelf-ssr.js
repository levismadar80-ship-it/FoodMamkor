// @ts-check
/**
 * Module:   holiday-shelf-ssr
 * Purpose:  Decides the home page's holiday and reads its shelf rows on the
 *           server (MEH-3993, 05/12), so the holiday shelf and the holiday story are
 *           in the first HTML. Before this the shelf was a 1px sentinel that
 *           read its rows when the reader scrolled near it, then inserted a
 *           ~450px section right above «מה קורה», in view (CLS 0.565 on
 *           spec 65 from the day Hanukkah began, 04/12).
 * Touches:  GET /holiday-mode, and through lib/holiday-shelf-rows.js
 *           GET /categories + /producers, each through lib/server-first-json.js
 *           (one attempt, 2.5 s, kept a minute with the page).
 * Does NOT: render anything, or pick rows (lib/holiday-shelf-rows.js does, the
 *           same code the browser runs). A failed read makes the shelf seed
 *           null, which the shelf reads as "ask from the browser", as before.
 * Related:  lib/whats-on-ssr.js (the same pattern for «מה קורה», MEH-4110),
 *           app/[locale]/home/HomeHolidayShelf.jsx, HomeHolidayStory.jsx.
 * History:  MEH-3993, 05/12 (creation).
 */
import { serverFirstJson } from "@/lib/server-first-json";
import { getActiveHoliday } from "@/lib/holidays";
import { HOLIDAY_SHELF_MAX, holidayShelfQuery, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";
import { israelToday } from "@/lib/israel-date";
import { slimCardList } from "@/lib/delivery-fee";
import { cacheLife } from "next/cache";

/**
 * Refreshed every minute, like the page's own reads (lib/server-first-json.js).
 * The year-long expiry is the page's own (a 1h expiry here cut the home
 * page's from 1y to 1h in the build table): a quiet hour must not make the
 * next visitor wait for a full render.
 */
const MINUTE = { stale: 60, revalidate: 60, expire: 31536000 };

/**
 * @typedef {{ query: string, href: string | null, rows: any[], categoryCount: number }} HolidayShelfSeed
 * @typedef {{ day: string, holiday: Record<string, any> | null, shelf: HolidayShelfSeed | null }} HolidaySeed
 *   `day` is the Israel day the holiday was decided for: a page served from
 *   the cache after midnight is checked against the browser's day.
 */

/**
 * The seed for the home page. The holiday comes from the clock, and under
 * cacheComponents a clock read outside a cache scope would make every home
 * load a function call (MEH-3887 kept the home page static), so
 * the decision is cached for a minute, like the page's own reads.
 * @returns {Promise<HolidaySeed | null>}
 */
export async function fetchHolidaySeed() {
  "use cache";
  cacheLife(MINUTE);
  return buildHolidaySeed(new Date());
}

/**
 * @param {Date} now
 * @returns {Promise<HolidaySeed | null>} null only when deciding failed outright.
 */
export async function buildHolidaySeed(now) {
  try {
    // MEH-882: the admin override replaces the date; a failed read leaves the
    // date standing (the browser did the same).
    const mode = await serverFirstJson("/holiday-mode", (j) => !!j && typeof j === "object");
    // Without the override the server cannot know the holiday for sure; the
    // browser decides it, as before, instead of a guess frozen for a minute.
    if (mode === null) return null;
    const day = israelToday(now);
    const forced = mode?.enabled && mode?.key ? getActiveHoliday(mode.key, now) : null;
    const holiday = forced || getActiveHoliday(null, now);
    const query = holidayShelfQuery(holiday);
    if (!holiday || !query) return { day, holiday, shelf: null };

    let failed = false;
    /** @type {import("@/lib/holiday-shelf-rows").ReadJson} */
    const read = async (path, params) => {
      const pairs = Object.entries(params ?? {}).map(([k, v]) => [k, String(v)]);
      const qs = pairs.length ? `?${new URLSearchParams(pairs)}` : "";
      const body = await serverFirstJson(`${path}${qs}`, Array.isArray);
      if (body === null) {
        failed = true;
        throw new Error(`holiday shelf: ${path} unavailable`);
      }
      return body;
    };
    const result = await loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX, read).catch(() => null);
    // A half-read shelf is not frozen into the page: the browser reads it whole.
    if (failed || !result) return { day, holiday, shelf: null };
    return { day, holiday, shelf: { query, ...result, rows: slimCardList(result.rows) } };
  } catch {
    return null;
  }
}
