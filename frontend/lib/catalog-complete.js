// @ts-check
/**
 * Module:   catalog-complete
 * Purpose:  The one answer to "is this GET /producers response the whole
 *           catalog?", for the server's chip gate and the browser's snapshot.
 * Does NOT: count anything (lib/producer-filters.js gatedAxisCounts does).
 * Related:  lib/catalog-chip-gate.js, lib/use-catalog-snapshot.js,
 *           lib/producer-filters.js (imports the page size from here).
 * History:  MEH-4400 (its own module so the snapshot does not import
 *           producer-filters, which seven component tests mock by hand).
 */

import SHARED from "@/lib/server-constants.json";

/**
 * The largest page GET /producers returns (limits.py
 * PRODUCERS_PAGE_MAX). Only a FALLBACK for completeness: with an X-Total-Count
 * the total decides.
 */
export const CATALOG_PAGE_MAX = SHARED.producers_page_max;

/**
 * Is a response of `sent` rows the whole catalog? Counts the rows the server
 * SENT: a row the browser's schema drops is not a row past the page (MEH-4400).
 * @param {number} sent
 * @param {number} [total] the response's X-Total-Count.
 * @returns {boolean}
 */
export function catalogLengthComplete(sent, total) {
  // A missing header reads as 0 through Number(); only a real total decides.
  const known = Number.isFinite(total) && Number(total) > 0;
  return known ? sent >= Number(total) : sent < CATALOG_PAGE_MAX;
}
