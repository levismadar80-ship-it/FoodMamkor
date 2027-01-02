// @ts-check
/**
 * Module:   map-ssr-producers
 * Purpose:  Fetch a representative batch of businesses server-side, for the
 *           sr-only index /map renders so Googlebot can see the businesses the
 *           interactive map holds (MEH-151).
 * Does NOT: feed the interactive map. That fetches live on the client
 *           (app/[locale]/map/state/useProducersFeed.js).
 * Related:  frontend/app/[locale]/map/page.js (its only caller),
 *           frontend/lib/all-producers.js.
 * History:  MEH-151 (the logic); MEH-3628 (throws at run time, see below); MEH-0000 (moved out of page.js so it can be
 *           TESTED. Its test file imported nothing from the page and re-
 *           implemented the function inline — "inline the same logic to verify
 *           contract", in its own words — so all six cases would have passed
 *           with the real function deleted.)
 */
import { readWholeCatalog } from "@/lib/all-producers"; // MEH-4467: the read every page shares

/**
 * @returns {Promise<Array<{id: string, name?: string, city?: string, slug?: string}>>}
 *   the businesses. At build time a miss returns [] (CI builds with no API, and
 *   this index is additive). At run time a miss THROWS: /map is prerendered and
 *   regenerated hourly since MEH-3628, and a thrown regeneration keeps the last
 *   good page, where [] would cache an empty index for an hour.
 */
export async function fetchProducersForSSR() {
  const producers = await readWholeCatalog();
  if (producers) return producers;
  // MEH-3628: only the build may swallow the miss.
  if (process.env.NEXT_PHASE === "phase-production-build") return [];
  throw new Error("the catalog was not read");
}
