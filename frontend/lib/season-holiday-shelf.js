// @ts-check
/**
 * Module:   season-holiday-shelf
 * Purpose:  The businesses of the nearest holiday on /producers/season
 *           (Sapir's card, 29/12/2026): the home shelf's own rows, minus the
 *           businesses the page already shows above.
 * Touches:  GET /categories, /producers through lib/server-first-json.js (one
 *           attempt each, kept five minutes like the page's own list).
 * Does NOT: decide which businesses fit a holiday (lib/holiday-shelf-rows.js),
 *           ask whether the holiday is near (the page names the nearest one,
 *           however far), or throw: a failed or slow read is `null`.
 * Related:  lib/holiday-shelf-ssr.js (the home page's read: only inside a
 *           holiday's window, and it lives in a "use cache" scope).
 * History:  MEH-4406 (creation, 29/12/2026).
 */
import { HOLIDAYS } from "@/lib/holidays";
import { HOLIDAY_PAGE_MIN, holidayPageHref } from "@/lib/holiday-pages";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";
import { serverFirstJson } from "@/lib/server-first-json";

/** The reads are serial and the page's HTML waits for them. */
const BUDGET_MS = 2500;
/** Fewer businesses than this is not a row (the home shelf's rule). */
const MIN_ROWS = 3;
const FIVE_MINUTES = { next: { revalidate: 300 } };

/**
 * @param {string} key holiday key
 * @param {Array<string | number>} shownIds businesses the page already shows
 * @returns {Promise<{ rows: any[], href: string } | null>} null: no row to draw
 */
export async function fetchSeasonHolidayShelf(key, shownIds) {
  const holiday = HOLIDAYS[key];
  // Pesach has no category: a free-text search is not a list we stand behind.
  if (!holiday?.categorySlug) return null;
  const shown = new Set(shownIds.map(String));
  let inCategory = 0;
  /** @type {import("@/lib/holiday-shelf-rows").ShelfGet} */
  const get = async (path, params) => {
    const query = params ? `?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}` : "";
    const data = await serverFirstJson(`${path}${query}`, Array.isArray, FIVE_MINUTES);
    if (path !== "/producers" || !data) return data;
    if (params?.category) inCategory = data.length;
    // Left out here, before the loader cuts to its maximum, so the next
    // business takes the place.
    return data.filter((/** @type {any} */ p) => !shown.has(String(p?.id)));
  };
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {Promise<null>} */
  const late = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), BUDGET_MS);
  });
  try {
    const result = await Promise.race([loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX, get), late]);
    if (!result || result.rows.length < MIN_ROWS) return null;
    // MEH-4285: a holiday page with fewer businesses than that is a thin page.
    const href = (inCategory >= HOLIDAY_PAGE_MIN ? holidayPageHref(key) : null) ?? result.href;
    return href ? { rows: result.rows, href } : null;
  } catch {
    // the shelf is left out; its reads reported their own failure through serverFetch or lib/api.js
    return null;
  } finally {
    clearTimeout(timer);
  }
}
