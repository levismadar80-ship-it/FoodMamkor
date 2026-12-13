// @ts-check
/**
 * Module:   producer-cache
 * Purpose:  MEH-4637: how long the server keeps business data, and the cache
 *           tag that lets the backend refresh it the moment a business saves.
 *           Pages refresh on change, not on a clock, so a bot visit no longer
 *           rebuilds a page every minute (Vercel bills each rebuild).
 * Touches:  nothing; constants for `serverFetch(url, PRODUCER_CACHE)`.
 * Does NOT: refresh anything. That is app/revalidate.json/route.js, called
 *           by backend/app/services/page_revalidate.py after a commit.
 * Related:  app/[locale]/[slug]/page.js · app/[locale]/[slug]/get-other-businesses.js
 *           · lib/landing-listing.js
 */

/** The one tag on every business read. The backend refreshes it on save. */
export const PRODUCERS_TAG = "producers";

/** The tags the refresh route accepts. */
export const REVALIDATE_TAGS = Object.freeze([PRODUCERS_TAG]);

/** A business read: refreshed on change, else once an hour. */
export const PRODUCER_REVALIDATE_S = 3600;

/** Activities (events, workshops) end with time, so a shorter clock too. */
export const ACTIVITY_REVALIDATE_S = 600;

/** `fetch` options for a business read. */
export const PRODUCER_CACHE = Object.freeze({
  next: { revalidate: PRODUCER_REVALIDATE_S, tags: [PRODUCERS_TAG] },
});

/** `fetch` options for a business's activities. */
export const ACTIVITY_CACHE = Object.freeze({
  next: { revalidate: ACTIVITY_REVALIDATE_S, tags: [PRODUCERS_TAG] },
});
