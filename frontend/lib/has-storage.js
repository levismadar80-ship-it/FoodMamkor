// @ts-check
/**
 * Module:   has-storage
 * Purpose:  Whether this browser gives us localStorage at all. False on the
 *           server, and where reading it throws (private mode, blocked cookies).
 * Used by:  lib/recently-viewed.js, lib/user-location.js.
 * History:  MEH-4467 (one copy instead of two).
 */
export function hasStorage() {
  try {
    return typeof window !== "undefined" && !!window.localStorage;
  } catch {
    // reading window.localStorage throws where storage is refused before lib/storage-fallback.js runs
    return false;
  }
}
