// @ts-check
/**
 * Post-login action queue. Stores one pending action in sessionStorage
 * so a guest tap on "save" that the browser list refused (full, or storage
 * blocked) can be replayed after authentication.
 *
 * Format: a single string key `post_login_action` holding
 *   "{verb}:{payload}" — currently only "favorite:{producer_id}".
 *
 * Kept in sessionStorage (not localStorage) so a closed tab clears the
 * intent — stale replay is worse than a missed one. The consumer is
 * guest-favorites.js getIdsToMove; the producer is use-guest-heart.js (MEH-4785).
 */

const KEY = "post_login_action";

export function enqueueFavoriteOnLogin(producerId) {
  if (typeof window === "undefined" || !producerId) return;
  try {
    window.sessionStorage.setItem(KEY, `favorite:${producerId}`);
  } catch {
    // Private mode / quota — accept silent loss rather than crash.
  }
}

export function readPendingAction() {
  if (typeof window === "undefined") return null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    const [verb, payload] = raw.split(":", 2);
    if (!verb || !payload) return null;
    return { verb, payload };
  } catch {
    // unreadable action: nothing to resume after sign-in
    return null;
  }
}

export function clearPendingAction() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(KEY);
  } catch { /* cannot remove: the action may be offered again after a later sign-in */ }
}


// Dismissal only cancels this card's request, never a later tap elsewhere.
export function cancelFavoriteOnLogin(producerId) {
  const pending = readPendingAction();
  if (pending?.verb === "favorite" && pending.payload === producerId) clearPendingAction();
}
