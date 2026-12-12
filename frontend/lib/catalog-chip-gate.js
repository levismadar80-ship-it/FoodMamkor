// @ts-check
/**
 * Module:   catalog-chip-gate
 * Purpose:  The count-gated chips' counts for one GET /producers response,
 *           taken over the rows the browser keeps, so the chips the server
 *           draws are the chips the browser's snapshot keeps (MEH-4400).
 * Does NOT: fetch (lib/chip-gate-ssr.js and app/[locale]/page.js do), or decide
 *           a chip (lib/producer-filters.js visibleAxisChips does).
 * Related:  lib/use-catalog-snapshot.js (the browser's side: ProducersFeedSchema
 *           on the same response), lib/producer-filters.js gatedAxisCounts.
 * History:  MEH-4400: the server counted the raw response and the browser the
 *           parsed one. A business whose row fails ProducerDetailSchema counted on the
 *           server only, and with five site-ordering businesses at a minimum of
 *           five, «הזמנה במהמקור» was drawn and then removed.
 */
import { catalogLengthComplete } from "@/lib/catalog-complete";
import { gatedAxisCounts } from "@/lib/producer-filters";
import { ProducersFeedSchema } from "@/lib/schemas";

/**
 * @param {unknown} catalog  GET /producers with no params, as the server sent it.
 * @param {number} [total]   its X-Total-Count.
 * @returns {{ counts: Record<string, number>, complete: boolean } | null}
 */
export function catalogChipGate(catalog, total) {
  if (!Array.isArray(catalog)) return null;
  const parsed = ProducersFeedSchema.safeParse(catalog);
  // No row parses: the browser's snapshot fails too and gates on the page's own
  // list, so the server has nothing it may promise.
  if (!parsed.success) return null;
  const gate = gatedAxisCounts(parsed.data, total);
  if (!gate) return null;
  // Whether the catalog is whole is about the rows the server SENT: a row
  // dropped for its shape is not a row past the page.
  return { counts: gate.counts, complete: catalogLengthComplete(catalog.length, total) };
}
