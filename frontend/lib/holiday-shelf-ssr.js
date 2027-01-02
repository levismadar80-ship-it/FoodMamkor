// @ts-check
/**
 * Module:   holiday-shelf-ssr
 * Purpose:  Reads the homepage holiday shelf's businesses on the server, so
 *           the shelf is in the first HTML and is not inserted above «מה
 *           קורה» after the page has painted (05/12: Hanukkah's shelf pushed
 *           the strip off a phone screen, CLS 0.57, flows/65 load guard).
 * Touches:  the home page's own reads of /categories and /producers when it
 *           hands them over (`shared`); what they do not hold is read through
 *           lib/server-first-json.js (one attempt, 2.5 s, HOME_CACHE, MEH-4825).
 *           Called inside the home page's "use cache" (fetchFirstPaint): it reads
 *           the clock, and after a failed read it asks that scope for a minute.
 * Does NOT: open a cache scope itself, pick the rows (lib/holiday-shelf-rows.js does, for both sides)
 *           or apply the admin override (/holiday-mode stays the browser's;
 *           a different holiday there drops this seed).
 * History:  MEH-4110 follow-up, 05/12 (creation; its card waits for room in Linear).
 */
import { cacheLife } from "next/cache";
import { HOME_CACHE, HOME_RETRY_LIFE } from "@/lib/producer-cache";
import { serverFirstJson } from "@/lib/server-first-json";
import { getActiveHoliday } from "@/lib/holidays";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";

/** The whole shelf read gets the budget of one first-paint read: its reads are serial. */
const SEED_BUDGET_MS = 2500;

/**
 * @typedef {{ categories: any[] | null, catalog: any[] | null, whole: boolean }} SharedReads
 *   what the page has already read: null is a read that failed.
 */

/**
 * The answer the page already holds, or undefined when the server must be asked.
 * A category's list is the catalog's own rows of that category, in its order.
 * @param {SharedReads | undefined} shared
 * @param {string} path
 * @param {Record<string, any>} [params]
 */
function heldAnswer(shared, path, params) {
  if (!shared) return undefined;
  if (path === "/categories") return shared.categories;
  const { category, limit, ...others } = params ?? {};
  if (path !== "/producers" || category == null || Object.keys(others).length > 0) return undefined;
  if (shared.catalog === null) return null;
  if (!shared.whole) return undefined;
  return shared.catalog.filter((p) => p?.categories?.some((/** @type {any} */ c) => c?.id === category)).slice(0, limit);
}

/**
 * A reader that remembers whether any read failed: a failed read becomes an
 * empty list inside loadHolidayShelfRows, which would look like "no
 * businesses" and stop the browser from trying again.
 */
/** @param {SharedReads | undefined} shared */
function trackedServerGet(shared) {
  const state = { failed: false };
  /** @type {import("@/lib/holiday-shelf-rows").ShelfGet} */
  const get = async (path, params) => {
    const held = heldAnswer(shared, path, params);
    if (held === null) state.failed = true;
    if (held !== undefined) return held;
    const query = params
      ? `?${new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]))}`
      : "";
    const data = await serverFirstJson(`${path}${query}`, Array.isArray, HOME_CACHE);
    if (data === null) state.failed = true;
    return data;
  };
  return { get, state };
}

/**
 * @param {Promise<SharedReads>} [reads] the page's own reads. Its catalog is
 *   the heaviest answer the server builds; asking for a part of it beside it
 *   made both late (02/01/2027: the 2.5 s ran out, MEH-4467).
 * @returns {Promise<{ key: string, upcoming: boolean, asOf: string, rows: any[], href: string | null, categoryCount: number } | null>}
 *   asOf — the moment the holiday was picked, so the shelf resolves it
 *   without reading the clock while the page is prerendered.
 *   null when no holiday is up, a read failed, or the reads took longer than
 *   SEED_BUDGET_MS (the shelf then reads it in the browser, as before).
 */
export async function fetchHolidayShelfSeed(reads) {
  const now = new Date();
  const holiday = getActiveHoliday(null, now);
  if (!holiday) return null;
  // Before the budget starts: the page waits for these reads anyway.
  const { get, state } = trackedServerGet(await reads);
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<null>} */
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), SEED_BUDGET_MS);
  });
  try {
    const result = await Promise.race([loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX, get), late]);
    if (!result || state.failed) {
      cacheLife(HOME_RETRY_LIFE);
      return null;
    }
    return { key: holiday.key, upcoming: Boolean(holiday.upcoming), asOf: now.toISOString(), ...result };
  } catch {
    cacheLife(HOME_RETRY_LIFE);
    return null;
  } finally {
    // The budget's timer would otherwise stay pending after a fast answer.
    clearTimeout(timer);
  }
}
