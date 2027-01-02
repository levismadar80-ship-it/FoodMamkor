/**
 * Module:   _known-rows
 * Purpose:  Fails a line of a spec's KNOWN list that allows something the page
 *           no longer does, so the list cannot keep a dead line (MEH-4821).
 * Contract: each row says `seenOn`, a page of the spec where it must still be
 *           needed on every run, or `dataDecides`, why no single page can promise that.
 *           The spec's test of that page expects `staleRows(...)` to be [].
 * Does NOT: notice that a `dataDecides` row went stale. Use it only for a
 *           difference that depends on the record or the counts on the backend.
 * Used by:  69-viewport-parity.spec.ts · 76-discovery-bar-parity.spec.ts
 */
export type StillNeeded = { seenOn: string; dataDecides?: never } | { dataDecides: string; seenOn?: never };

/** The rows that had to be needed on `page` and were not, by their reason. */
export function staleRows<Row extends StillNeeded & { reason: string }>(rows: readonly Row[], page: string, needed: (row: Row) => boolean): string[] {
  return rows.filter((row) => row.seenOn === page && !needed(row)).map((row) => `stale KNOWN row, delete it: ${row.reason}`);
}
