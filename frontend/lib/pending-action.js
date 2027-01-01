// @ts-check
/**
 * Module:   pending-action
 * Purpose:  One-shot "finish what the guest started" intent across the login
 *           round-trip (MEH-1334 revision-2 #7): a guest tap on שמירה/מעקב
 *           stores the intended action + scroll position; after sign-in the
 *           button that owns the action consumes the intent, completes the
 *           original action automatically, and restores the scroll position —
 *           no dead-end at the login screen. An intent may carry a small
 *           draft (`data`), e.g. the custom request form a guest had filled.
 * Does NOT: perform the action itself (FavoriteButton owns its API call)
 *           or persist beyond the tab (sessionStorage).
 * Related:  components/FavoriteButton.jsx,
 *           components/LoginPromptModal.jsx (the login hand-off).
 * History:  MEH-1334 chunk 1 (creation); MEH-1363 (follow intent retired
 *           with the follow button — a stored one expires unconsumed);
 *           MEH-4389 (optional draft data, for the custom request photo).
 */

const KEY = "pending_action";
/** «לעדכן אותי» on a sold-out product / on a full time (components/public/PendingAlerts.jsx). */
export const RESTOCK_INTENT = "restock";
export const SLOT_ALERT_INTENT = "slot_alert";
/** An intent older than this is dropped: she gave up on the sign-in. */
const PENDING_TTL_MS = 30 * 60 * 1000;

/**
 * Store a guest's intended action before the login hand-off.
 * @param {string} type @param {string | number} producerId @param {unknown} [data]
 */
export function setPendingAction(type, producerId, data = null) {
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ type, producerId, scrollY: window.scrollY, data, at: Date.now() }),
    );
  } catch {
    // storage unavailable (private mode) — login still works, just no auto-complete
  }
}

/** Drop a stored intent (guest dismissed the login prompt). */
export function clearPendingAction() {
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* cannot remove: the intent expires by its age check anyway */ }
}

/**
 * Consume the stored intent if it matches this action + producer.
 * Removes the key on match (one-shot — a StrictMode double-effect or a second
 * mount finds nothing), so callers can act on the return value directly.
 * @returns {{ scrollY: number, data: any } | null}
 * @param {string} type @param {string | number} producerId
 */
export function consumePendingAction(type, producerId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const intent = JSON.parse(raw);
    if (intent?.type !== type || intent?.producerId !== producerId) return null;
    sessionStorage.removeItem(KEY);
    // An intent with no time (stored before the TTL existed) still counts.
    const now = Date.now();
    const age = now - Number(intent.at ?? now);
    if (!(age >= 0 && age < PENDING_TTL_MS)) return null;
    return { scrollY: Number(intent.scrollY) || 0, data: intent.data ?? null };
  } catch {
    // unreadable or garbled intent: nothing pending
    return null;
  }
}
