// @ts-check
/**
 * Module:   catalog-for-cache
 * Purpose:  The whole catalog for a "use cache" function, with the cache life
 *           set by the answer: an hour when the backend answered, a minute
 *           when it did not, so one blip does not stick for an hour.
 *           One owner for /llms.txt and the meta descriptions (MEH-4459).
 * Touches:  GET /producers through fetchAllProducers.
 * Does NOT: open a cache scope itself. Call it from inside a "use cache"
 *           function; cacheLife applies to that scope.
 * Related:  lib/llms-text.js, lib/top-categories.js
 */
import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { fetchAllProducers } from "@/lib/all-producers";
import { PRODUCER_CACHE, PRODUCERS_TAG } from "@/lib/producer-cache";

/** @returns {Promise<Awaited<ReturnType<typeof fetchAllProducers>> | null>} */
export async function catalogForCache() {
  // MEH-4821: a business that saves a price or hours is read anew here too, as
  // on its page. Without the tag the text pages kept the old ones for an hour.
  cacheTag(PRODUCERS_TAG);
  let producers = null;
  try {
    // MEH-4467: the same stored answer as lib/catalog-counts.js, one heavy read for both.
    producers = await fetchAllProducers({ cache: PRODUCER_CACHE });
  } catch {
    producers = null;
  }
  if (producers) cacheLife("hours");
  else cacheLife({ stale: 60, revalidate: 60, expire: 3600 });
  return producers;
}
