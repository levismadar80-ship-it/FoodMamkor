// @ts-check
/**
 * Module:   home-clock-ssr
 * Purpose:  The time the home page's server render reads, for the weekly
 *           «היכרות» pick (MEH-4406). Under cacheComponents a clock read while
 *           prerendering must sit in "use cache", or the build fails on
 *           `new Date()` (blocking-prerender-current-time).
 * Does NOT: pick the business (lib/featured-producer.js does), or fetch.
 * Related:  lib/holiday-shelf-ssr.js (the same pattern and the same minute),
 *           app/[locale]/page.js (the one caller).
 * History:  MEH-4406 (creation, 20/12/2026).
 */
import { cacheLife } from "next/cache";

/**
 * Now, as an ISO string, cached for a minute like the page's other
 * first-paint reads. A week changes on Saturday night; a minute late is fine.
 * @returns {Promise<string>}
 */
export async function homeClockNow() {
  "use cache";
  cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  return new Date().toISOString();
}
