// @ts-check
/**
 * Module:   chip-gate-ssr
 * Purpose:  The counts of the count-gated filter chips, read on the server, so
 *           a list page draws those chips in its server HTML and they do not
 *           arrive after the first paint.
 * Does NOT: send the catalog to the browser. Only the counts leave the server.
 * Related:  lib/producer-filters.js (gatedAxisCounts, visibleAxisChips
 *           `pendingCounts`), app/[locale]/producers/page.jsx,
 *           app/[locale]/map/page.js.
 * History:  MEH-4063 (written inside the /producers page); MEH-4109 (moved here
 *           when /map became its second caller); MEH-4400 (counts the parsed rows);
 *           MEH-4467 (the shared catalog read, not a list request of its own).
 */
import { readWholeCatalog } from "@/lib/all-producers";
import { catalogChipGate } from "@/lib/catalog-chip-gate";

/**
 * Fails soft to null, which the page reads as "no server answer": the chips
 * then wait for the browser's own read.
 *
 * @returns {Promise<{counts: Record<string, number>, complete: boolean} | null>}
 */
export async function fetchChipGate() {
  const producers = await readWholeCatalog();
  // MEH-4400: counted over the rows the browser's schema keeps.
  return producers && catalogChipGate(producers, producers.length);
}
