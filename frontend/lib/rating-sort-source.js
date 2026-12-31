// @ts-check
/**
 * Module:   rating-sort-source
 * Purpose:  One answer, for every page that offers «מיון» (/producers and the
 *           home, category, diet and holiday pages): are there enough reviewed
 *           businesses to sort by rating?
 * Does NOT: hold the threshold (lib/rating-gate.js) or draw the sort.
 * History:  MEH-4821: moved here from app/[locale]/producers/page.jsx, unchanged.
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { RATING_SORT_THRESHOLD, isRatingSortEnabled } from "@/lib/rating-gate";

/** Shared with the list pages' own reads (MEH-1876). */
export const CATALOG_REVALIDATE_SECONDS = 30;

/**
 * MEH-1864: is a sort-by-rating control worth offering at all?
 *
 * One extra SSR request against the SAME endpoint, cached for
 * CATALOG_REVALIDATE_SECONDS alongside the page fetch (MEH-1876 moved this off
 * a hardcoded 60) — no new backend surface, no client-side cost. `?sort=rating`
 * orders reviewed businesses strictly above unreviewed ones, so counting the
 * reviewed rows inside a RATING_SORT_THRESHOLD-sized window answers
 * "are there >= threshold reviewed businesses?" exactly (see lib/rating-gate.js).
 *
 * Fail-closed: any network/parse error hides the rating sort rather than
 * offering an ordering we could not verify has data behind it. That answer is
 * null, not false: a page that keeps its HTML knows to build itself again soon.
 */
export async function fetchRatingSortEnabled(cache = { next: { revalidate: CATALOG_REVALIDATE_SECONDS } }) {
  try {
    const res = await serverFetch(
      `${API_URL}/producers?sort=rating&limit=${RATING_SORT_THRESHOLD}&offset=0`,
      cache,
    );
    if (!res.ok) return null;
    const items = await res.json();
    return isRatingSortEnabled(items);
  } catch {
    // serverFetch reported a failed read; the list keeps its default sort
    return null;
  }
}
