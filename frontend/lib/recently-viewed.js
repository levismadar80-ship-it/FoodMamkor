// @ts-check
/**
 * Recently-viewed producers — localStorage helpers (MEH-11).
 *
 * Storage shape:
 *   [{ id: string|number, viewedAt: number }, …]   // cap 5, newest first
 *
 * Backward-compat: previous implementation stored bare [id1, id2, …]
 * with no timestamps. We can't honor a 7-day TTL on those entries
 * (we don't know when they were viewed), so legacy storage is treated
 * as expired and silently cleared the next time the page reads.
 */

export const STORAGE_KEY = "recently_viewed";
export const MAX_ENTRIES = 5;
export const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// MEH-3080 (Sapir 22/12): the home shelf shows only with three or more recent
// views; one or two show nothing (a lone card looked empty, and a small row
// under the search was not clear, Sapir 22/12 evening). Decided by the STORED
// count, which an inline script can read before the first paint.
export const COMPACT_MAX = 2;

/**
 * @param {number} count fresh stored views
 * @returns {"none" | "shelf"}
 */
export function recentLayout(count) {
  return count > COMPACT_MAX ? "shelf" : "none";
}

/**
 * An inline script that un-hides the element right before it when the fresh
 * stored count is within [min, max]. Same key and TTL as below.
 * @param {number} min
 * @param {number} max
 */
export function recentPrepaintScript(min, max) {
  return `(function(s){try{var a=JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)})||"[]"),t=Date.now()-${TTL_MS};` +
    'var n=Array.isArray(a)?a.filter(function(e){return e&&typeof e==="object"&&e.viewedAt>t}).length:0;' +
    `if(n>=${min}&&n<=${max})s.hidden=false}catch(e){/*storage refused or garbled: the row stays hidden*/}})(document.currentScript.previousElementSibling)`;
}

/**
 * Whether a localStorage handle is available.
 * Guards SSR + private-mode quirks where window/localStorage throws on access.
 */
function hasStorage() {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    // reading window.localStorage throws where storage is refused before lib/storage-fallback.js runs
    return false;
  }
}

/**
 * Read the raw stored array. Returns [] on missing/invalid/legacy shape.
 * Pure read — does NOT prune; pruning happens in getRecentlyViewedIds().
 */
function readRaw() {
  if (!hasStorage()) return [];
  try {
    // eslint-disable-next-line no-restricted-syntax -- measured with a returning visitor in e2e/flows/50-returning-visitor-no-shift.spec.ts (MEH-3858)
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // Detect legacy bare-id format ([id, id, …] instead of [{id, viewedAt}, …]):
    // every element must be an object with id+viewedAt to be considered current.
    if (
      parsed.length > 0 &&
      parsed.some((e) => e == null || typeof e !== "object" || !("id" in e))
    ) {
      // Legacy shape — drop everything (treat as expired) and clear.
      window.localStorage.removeItem(STORAGE_KEY);
      return [];
    }
    return parsed;
  } catch {
    // unreadable or garbled list: nothing recently viewed
    return [];
  }
}

/**
 * Get the IDs of recently viewed producers, newest first, capped at
 * MAX_ENTRIES, with anything older than TTL_MS filtered out.
 */
export function getRecentlyViewedIds(now = Date.now()) {
  const fresh = readRaw().filter(
    (e) => typeof e.viewedAt === "number" && now - e.viewedAt < TTL_MS,
  );
  return fresh.slice(0, MAX_ENTRIES).map((e) => e.id);
}

/**
 * Push a producer onto the recently-viewed list. Dedups by id (the
 * existing entry is removed before unshifting the new stamped entry),
 * caps the list at MAX_ENTRIES, and writes synchronously.
 *
 * Safe to call from a useEffect on producer detail mount.
 */
export function pushRecentlyViewed(producerId, now = Date.now()) {
  if (producerId == null || !hasStorage()) return;
  try {
    const existing = readRaw().filter((e) => e.id !== producerId);
    const next = [{ id: producerId, viewedAt: now }, ...existing].slice(
      0,
      MAX_ENTRIES,
    );
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Quota / private-mode failures — fail silently, this is a nice-to-have.
  }
}

/**
 * Drop ids the server no longer has (a 404: the business left the site),
 * so the home page's strip stops reserving room for them (MEH-3080).
 * @param {Array<string|number>} ids
 */
export function forgetRecentlyViewed(ids) {
  if (!ids?.length || !hasStorage()) return;
  try {
    const gone = new Set(ids.map(String));
    const next = readRaw().filter((e) => !gone.has(String(e.id)));
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Same as pushRecentlyViewed: a nice-to-have.
  }
}
