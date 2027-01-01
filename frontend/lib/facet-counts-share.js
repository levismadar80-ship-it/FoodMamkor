// @ts-check
/**
 * Module:   facet-counts-share
 * Purpose:  The answers lib/use-facet-counts.js shares between callers.
 * Touches:  this tab's memory only.
 * Does NOT: import anything, for the reason in lib/kept-drafts.js.
 * Related:  lib/use-facet-counts.js.
 */

/** @type {Map<string, { at: number, answer: Promise<Record<string, number> | null> }>} */
export const shared = new Map();

/** Tests only: forget the shared answers. */
export function resetFacetCountsShare() {
  shared.clear();
}
