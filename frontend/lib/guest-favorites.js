// @ts-check
/**
 * Module:   guest-favorites
 * Purpose:  The businesses a visitor saved with the heart while signed out,
 *           kept in this browser only (MEH-4785). Business ids, newest first.
 *           lib/guest-favorites-merge.js moves them to the account on sign-in.
 * Does NOT: call the API, hold a signed-in person's favorites (that is
 *           lib/favorites-cache.js), or survive cleared browser data.
 * Related:  lib/use-guest-heart.js, app/[locale]/favorites/GuestFavorites.jsx.
 *           Named in /privacy (sections.cookies.storage_12).
 */
import { cancelFavoriteOnLogin, clearPendingAction, readPendingAction } from "@/lib/post-login-action";
import { notifyClientStore } from "@/lib/use-client-store";

export const GUEST_FAVORITES_KEY = "guest_favorites";
const HINT_KEY = "guest_favorites_signin_hint";

// /favorites reads one business per request for a guest and sign-in sends one
// POST per business (60 a minute), so the list stays well under both.
export const GUEST_FAVORITES_MAX = 30;
/** From this many saves the heart suggests signing in, once per browser. */
const SIGN_IN_HINT_FROM = 3;

const ID = /^[\w-]{1,64}$/;

/** @returns {string[]} newest first */
export function getGuestFavoriteIds() {
  if (typeof window === "undefined") return [];
  try {
    // eslint-disable-next-line no-restricted-syntax -- read through useStoredValue (empty until hydrated) or inside a tap / sign-in, never painted at load
    const parsed = JSON.parse(window.localStorage.getItem(GUEST_FAVORITES_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter((id) => typeof id === "string" && ID.test(id));
    return [...new Set(valid)].slice(0, GUEST_FAVORITES_MAX);
  } catch {
    // unreadable or garbled list: no guest hearts, as for a new visitor
    return [];
  }
}

/** @param {string[]} ids @returns {boolean} false when the browser refused the write */
function writeIds(ids) {
  try {
    if (ids.length) window.localStorage.setItem(GUEST_FAVORITES_KEY, JSON.stringify(ids));
    else window.localStorage.removeItem(GUEST_FAVORITES_KEY);
  } catch {
    // full quota: the caller is told the heart was not kept
    return false;
  }
  notifyClientStore();
  return true;
}

/** @param {string | number} id */
export function isGuestFavorite(id) {
  return getGuestFavoriteIds().includes(String(id));
}

/**
 * @param {string | number} id
 * @returns {boolean} false when nothing was kept: storage is blocked, or the
 *   list is full. The caller then asks to sign in instead of claiming a save.
 */
export function addGuestFavorite(id) {
  const ids = getGuestFavoriteIds().filter((x) => x !== String(id));
  if (ids.length >= GUEST_FAVORITES_MAX) return false;
  return writeIds([String(id), ...ids]);
}

/**
 * «ביטול» on a removal: back in the place it had.
 * @param {string | number} id @param {number} place
 * @returns {boolean} false when it was not put back
 */
export function putGuestFavoriteBack(id, place) {
  const ids = getGuestFavoriteIds();
  if (ids.includes(String(id))) return true;
  if (ids.length >= GUEST_FAVORITES_MAX) return false;
  return writeIds([...ids.slice(0, Math.max(0, place)), String(id), ...ids.slice(Math.max(0, place))]);
}

/**
 * What a sign-in moves to the account: the list, and the one business the
 * browser could not keep (post-login-action.js), tapped last.
 * @returns {string[]} newest first
 */
export function getIdsToMove() {
  const pending = readPendingAction();
  const ids = getGuestFavoriteIds();
  if (pending?.verb !== "favorite" || !ID.test(pending.payload)) return ids;
  return [pending.payload, ...ids.filter((id) => id !== pending.payload)];
}

/** @param {Array<string | number>} gone */
export function forgetGuestFavorites(gone) {
  const drop = new Set(gone.map(String));
  drop.forEach(cancelFavoriteOnLogin);
  // Read fresh on every call: another tab may have saved since.
  const before = getGuestFavoriteIds();
  const after = before.filter((id) => !drop.has(id));
  if (after.length !== before.length) writeIds(after);
}

/** Sign-out and account deletion (not an expired session). */
export function clearGuestFavorites() {
  clearPendingAction();
  writeIds([]);
}

/** True once per browser, on the save that reaches SIGN_IN_HINT_FROM. */
export function takeSignInHint() {
  if (getGuestFavoriteIds().length < SIGN_IN_HINT_FROM) return false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- read inside a click handler
    if (window.localStorage.getItem(HINT_KEY)) return false;
    window.localStorage.setItem(HINT_KEY, "1");
    return true;
  } catch {
    // cannot keep the hint: do not show it, or it would show on every heart
    return false;
  }
}
