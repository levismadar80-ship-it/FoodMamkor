// @ts-check
/**
 * Module:   ui/row-list-look
 * Purpose:  The classes of rows with a line between them, one line colour.
 * Used by:  ui/RowList, and whatever cannot be one: a <Reorder.Group>, a
 *           <tbody>, a <section> or <dl> that keeps its own tag.
 * Does NOT: pad the rows: each row keeps its own padding.
 * History:  MEH-4467 (28/12/2026)
 */

const EDGES = {
  none: "divide-y divide-border",
  lines: "divide-y divide-border border-y border-border",
  box: "divide-y divide-border border border-border rounded-lg bg-surface",
};

/**
 * @param {"none" | "lines" | "box"} [edge] what stands around the list:
 * nothing, a line above and below, or a white box.
 */
export function rowListLook(edge = "none") {
  return EDGES[edge] ?? EDGES.none;
}
