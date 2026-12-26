// @ts-check
/**
 * Module:   empty-page-businesses-ssr
 * Purpose:  The businesses of an empty hub page, read on the server so they are
 *           in the first HTML and nothing under them moves.
 * Does NOT: throw. A failed read is null, and the browser then asks itself.
 * Related:  lib/empty-page-businesses.js (what is read, who qualifies).
 * History:  MEH-3080 follow-up, 23/12/2026 (creation).
 */
import { serverFirstJson } from "@/lib/server-first-json";
import { emptyPagePath, parseStripBusinesses } from "@/lib/empty-page-businesses";

/**
 * @param {import("@/lib/empty-page-businesses").EmptyPageKind} kind
 * @returns {Promise<import("@/lib/empty-page-businesses").StripBusiness[] | null>}
 */
export async function emptyPageBusinesses(kind) {
  const rows = await serverFirstJson(emptyPagePath(kind), Array.isArray);
  return rows ? parseStripBusinesses(rows) : null;
}
