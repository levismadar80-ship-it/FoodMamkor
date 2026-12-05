// @ts-check
/**
 * Module:   holiday-shelf-ssr
 * Purpose:  Reads the homepage holiday shelf's businesses on the server, so
 *           the shelf is in the first HTML and is not inserted above «מה
 *           קורה» after the page has painted (05/12: Hanukkah's shelf pushed
 *           the strip off a phone screen, CLS 0.57, flows/65 load guard).
 * Touches:  GET /categories, /producers through lib/server-first-json.js
 *           (one attempt, 2.5 s, kept a minute with the page).
 * Does NOT: pick the rows (lib/holiday-shelf-rows.js does, for both sides)
 *           or apply the admin override (/holiday-mode stays the browser's;
 *           a different holiday there drops this seed).
 * History:  MEH-4110 follow-up, 05/12 (creation; its card waits for room in Linear).
 */
import { serverFirstJson } from "@/lib/server-first-json";
import { getActiveHoliday } from "@/lib/holidays";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";

/** @type {import("@/lib/holiday-shelf-rows").ShelfGet} */
const serverGet = (path, params) => {
  const query = params
    ? `?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`
    : "";
  return serverFirstJson(`${path}${query}`, Array.isArray);
};

/**
 * @returns {Promise<{ key: string, rows: any[], href: string | null, categoryCount: number } | null>}
 *   null when no holiday is up or the read failed (the shelf then reads it
 *   in the browser, as before).
 */
export async function fetchHolidayShelfSeed() {
  const holiday = getActiveHoliday();
  if (!holiday) return null;
  try {
    const result = await loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX, serverGet);
    return { key: holiday.key, ...result };
  } catch {
    return null;
  }
}
