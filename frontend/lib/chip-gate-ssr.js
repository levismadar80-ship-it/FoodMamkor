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
 *           when /map became its second caller); MEH-4400 (counts the parsed rows).
 */
import { API_URL } from "@/lib/env";
import { catalogChipGate } from "@/lib/catalog-chip-gate";
import { serverFetch } from "@/lib/server-fetch";

/**
 * The same request the browser's catalog snapshot sends (GET /producers, no
 * params). Fails soft to null, which the page reads as "no server answer": the
 * chips then wait for the browser's own read, as before.
 *
 * @param {number} revalidateSeconds how long the server may reuse the answer.
 * @returns {Promise<{counts: Record<string, number>, complete: boolean} | null>}
 */
export async function fetchChipGate(revalidateSeconds) {
  try {
    const res = await serverFetch(`${API_URL}/producers`, { next: { revalidate: revalidateSeconds } });
    if (!res.ok) return null;
    // MEH-4400: counted over the rows the browser's schema keeps.
    return catalogChipGate(await res.json(), Number(res.headers.get("x-total-count")));
  } catch {
    // serverFetch reported a failed read; a bad body leaves the chips to the browser's own read
    return null;
  }
}
