// @ts-check
/**
 * Module:   rating-sort-source
 * Purpose:  One answer, for every page that offers «מיון» (/producers and the
 *           home, category, diet and holiday pages): are there enough reviewed
 *           businesses to sort by rating?
 * Does NOT: hold the threshold (lib/rating-gate.js) or draw the sort.
 * History:  MEH-4821: moved here from app/[locale]/producers/page.jsx, unchanged.
 */
import { readWholeCatalog } from "@/lib/all-producers";
import { isRatingSortEnabled } from "@/lib/rating-gate";

/** Shared with the list pages' own reads (MEH-1876). */
export const CATALOG_REVALIDATE_SECONDS = 30;

/**
 * MEH-1864: is a sort-by-rating control worth offering at all? Counted over
 * the catalog every page shares (MEH-4467: it was a list request per page).
 *
 * Fail-closed: an unread catalog hides the rating sort rather than offering an
 * ordering we could not verify has data behind it. That answer is null, not
 * false: a page that keeps its HTML knows to build itself again soon.
 * @returns {Promise<boolean | null>}
 */
export async function fetchRatingSortEnabled() {
  const producers = await readWholeCatalog();
  return producers && isRatingSortEnabled(producers);
}
