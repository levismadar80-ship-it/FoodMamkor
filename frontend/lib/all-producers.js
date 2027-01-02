// @ts-check
/**
 * Module:   all-producers
 * Purpose:  Every approved business, walked page by page over GET /producers.
 *           One owner for the walk that /sitemap.xml and /llms.txt both need.
 * Touches:  Railway backend over HTTP (serverFetch).
 * Does NOT: decide what a consumer prints — sitemap.js and app/llms.txt do.
 * Related:  app/sitemap.js, app/llms.txt/route.js
 * History:  MEH-2787 (walk written in sitemap.js); MEH-3953 (moved here so
 *           /llms.txt reuses it instead of a second copy).
 */
import "server-only";
import { CATALOG_PAGE_MAX } from "@/lib/catalog-complete";
import { API_URL } from "@/lib/env";
import { cache } from "react";
import { PRODUCER_CACHE } from "@/lib/producer-cache";
import { serverFetch } from "@/lib/server-fetch";

// MEH-2787 — the listing endpoint caps `limit` at 100
// (backend/app/routers/producers.py:220), so the whole catalog needs an
// offset walk. sitemaps.org allows 50,000 URLs per file and we are nowhere
// near it, so a loop is enough; `generateSitemaps` would be premature.
const PRODUCERS_PAGE_SIZE = CATALOG_PAGE_MAX;
const PRODUCERS_MAX_PAGES = 20; // 2,000 businesses

/**
 * One page of the walk; null when it was not read.
 * @param {number} page
 * @param {{ signal?: AbortSignal, cache?: RequestInit }} options
 */
async function readPage(page, { signal, cache }) {
  const query = `sort=newest&limit=${PRODUCERS_PAGE_SIZE}&offset=${page * PRODUCERS_PAGE_SIZE}`;
  try {
    const res = await serverFetch(`${API_URL}/producers?${query}`, { ...cache, signal });
    return res.ok ? await res.json() : null;
  } catch (error) {
    if (!signal?.aborted) throw error;
    return null;
  }
}

/**
 * Every approved business, walked page by page.
 *
 * THE WALK IS ONLY SAFE BECAUSE THE LISTING IS TOTALLY ORDERED. Commit 1 of
 * this PR added `Producer.id.asc()` as a final unique key in
 * backend/app/services/producer_listing.py. Without it, two pages of the same
 * query are two statements over a non-unique order, and a row on the boundary
 * can repeat while another disappears — which in a sitemap means a business
 * silently missing from search. Do not port this loop to an endpoint whose
 * ordering you have not checked.
 *
 * `sort=newest`: the default order changes at midnight, in the middle of a walk
 * that starts just before it.
 *
 * @param {{ signal?: AbortSignal, cache?: RequestInit, whole?: boolean }} [options]
 *   signal: the caller's own time limit. When it runs out in the middle, the
 *   pages already read are returned. cache: how long the answers are kept.
 *   whole: part of the catalog is null too (a count of a part is a wrong count).
 * @returns {Promise<Array|null>} the businesses, or null when the API is
 *   unreachable — null is distinct from [] so the caller keeps today's
 *   fail-closed behaviour (emit no producer URLs) rather than publishing a
 *   sitemap that claims the catalog is empty.
 */
export async function fetchAllProducers({ signal, cache, whole = false } = {}) {
  const all = [];
  for (let page = 0; page < PRODUCERS_MAX_PAGES; page++) {
    const batch = await readPage(page, { cache, signal });
    if (!Array.isArray(batch)) {
      // A mid-walk failure returns what was collected (the sitemap and llms.txt
      // then miss the rest until the next rebuild); a first-page failure
      // returns null so neither claims the catalog is empty.
      return page === 0 || whole ? null : all;
    }
    all.push(...batch);
    if (batch.length < PRODUCERS_PAGE_SIZE) return all;
  }
  console.warn(
    `[all-producers] producer walk hit the ${PRODUCERS_MAX_PAGES}-page cap ` +
      `(${PRODUCERS_MAX_PAGES * PRODUCERS_PAGE_SIZE} businesses). Businesses past ` +
      `that are NOT in /sitemap.xml or /llms.txt — raise PRODUCERS_MAX_PAGES.`,
  );
  return whole ? null : all;
}


/**
 * The whole catalog, or null when any of it was not read: unknown is never
 * empty. MEH-4467: THE read for anything that counts or gates over every
 * business. All its callers share one stored answer, dropped when a business
 * is saved; a list request of their own would wait in line at the server.
 * @type {() => Promise<any[] | null>}
 */
export const readWholeCatalog = cache(async function readWholeCatalog() {
  try {
    return await fetchAllProducers({ cache: PRODUCER_CACHE, whole: true });
  } catch {
    // serverFetch reported the failed read; null tells the caller it is unknown
    return null;
  }
});
