// @ts-check
/**
 * Module:   nav-gate-cache
 * Purpose:  The session cache of the menu links that appear only when there is
 *           something behind them: one small record per link, forgotten after
 *           its time.
 * Does NOT: decide whether a link shows, or fetch. A broken or blocked storage
 *           reads as «nothing cached», never as an error: it must not hide a link.
 * Related:  lib/use-events-nav-gate.js, use-experiences-nav-gate.js,
 *           use-hub-nav-gate.js, use-my-orders-nav-gate.js (the callers).
 * History:  MEH-1918, MEH-2965 (the rule), MEH-4467 (one copy of four).
 */

/**
 * @param {string} key
 * @param {number} ttlMs
 * @returns {Record<string, any> | null} the record, or null when there is none, it is too old or it cannot be read
 */
export function readGateCache(key, ttlMs) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- nav-link cache, read in a layout effect before the first paint (MEH-2965)
    const record = JSON.parse(sessionStorage.getItem(key) || "null");
    return typeof record?.at === "number" && Date.now() - record.at <= ttlMs ? record : null;
  } catch {
    // unreadable or garbled record: no cached answer, the nav reads the server
    return null;
  }
}

/** @param {string} key @param {Record<string, any>} record */
export function writeGateCache(key, record) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ ...record, at: Date.now() }));
  } catch {
    // Caching is an optimisation. Failing to cache is not failing.
  }
}
