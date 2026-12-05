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
import { cacheLife } from "next/cache";
import { serverFirstJson } from "@/lib/server-first-json";
import { getActiveHoliday } from "@/lib/holidays";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";

/** The whole shelf read gets the budget of one first-paint read: its reads are serial. */
const SEED_BUDGET_MS = 2500;

/**
 * A reader that remembers whether any read failed: a failed read becomes an
 * empty list inside loadHolidayShelfRows, which would look like "no
 * businesses" and stop the browser from trying again.
 */
function trackedServerGet() {
  const state = { failed: false };
  /** @type {import("@/lib/holiday-shelf-rows").ShelfGet} */
  const get = async (path, params) => {
    const query = params
      ? `?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`
      : "";
    const data = await serverFirstJson(`${path}${query}`, Array.isArray);
    if (data === null) state.failed = true;
    return data;
  };
  return { get, state };
}

/**
 * @returns {Promise<{ key: string, upcoming: boolean, asOf: string, rows: any[], href: string | null, categoryCount: number } | null>}
 *   asOf — the moment the holiday was picked, so the shelf resolves it
 *   without reading the clock while the page is prerendered.
 *   null when no holiday is up, a read failed, or the reads took longer than
 *   SEED_BUDGET_MS (the shelf then reads it in the browser, as before).
 */
export async function fetchHolidayShelfSeed() {
  // Which holiday is up reads the clock, and under cacheComponents a clock read
  // while prerendering must sit in "use cache" (the build failed on `new Date()`
  // for /he without it). A minute, like the page's other first-paint reads.
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  const now = new Date();
  const holiday = getActiveHoliday(null, now);
  if (!holiday) return null;
  const { get, state } = trackedServerGet();
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<null>} */
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), SEED_BUDGET_MS);
  });
  try {
    const result = await Promise.race([loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX, get), late]);
    if (!result || state.failed) return null;
    return { key: holiday.key, upcoming: Boolean(holiday.upcoming), asOf: now.toISOString(), ...result };
  } catch {
    return null;
  } finally {
    // The budget's timer would otherwise stay pending after a fast answer.
    clearTimeout(timer);
  }
}
