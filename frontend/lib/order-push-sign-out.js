// @ts-check
/**
 * Module:   order-push-sign-out
 * Purpose:  A deliberate sign-out also ends «התראה על הזמנה חדשה» on this
 *           browser: the notification names a buyer, and the next person at
 *           the device is not the business. When the same person signs in
 *           again here, it comes back by itself, so she does not stop hearing
 *           about orders without knowing.
 * Touches:  GET|POST|DELETE /producers/me/push-subscription · the browser's
 *           push subscription (read) · localStorage
 *           "mehamakor.order_push_back" (the account it comes back for).
 * Does NOT: unsubscribe the browser itself: the favorite-business alerts share
 *           that one subscription (OrdersPushRow). Does NOT run when a session
 *           only expires: the same person is still there. Never throws, and
 *           never holds the sign-out for more than LIMIT_MS.
 * Related:  lib/auth-context.js (calls both), backend/app/routers/business_push.py
 * History:  Refs MEH-4650 (creation, 27/12/2026)
 */

import api from "@/lib/api";

const ROW = "/producers/me/push-subscription";
const BACK_FOR = "mehamakor.order_push_back";
const LIMIT_MS = 2000;

function granted() {
  const win = /** @type {any} */ (globalThis);
  return win.Notification?.permission === "granted" && "serviceWorker" in (win.navigator ?? {});
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** @param {string} text */
async function sha256(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * @param {string} token the session being left
 * @param {string} accountId
 * @param {AbortSignal} signal
 */
async function endHere(token, accountId, signal) {
  const sub = await currentSubscription();
  if (!sub || signal.aborted) return;
  // Not lib/api.js: it reads the stored token, which is already gone, and a
  // 401 there would announce «the session expired» in the middle of a sign-out.
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const state = await fetch(`/api${ROW}?endpoint=sha256:${await sha256(sub.endpoint)}`, { headers, signal });
  // Not a business's account (403), or this browser never had it on: nothing to end.
  if (!state.ok || !(await state.json())?.subscribed) return;
  const removed = await fetch(`/api${ROW}`, {
    method: "DELETE",
    headers,
    signal,
    body: JSON.stringify({ endpoint: sub.endpoint }),
  });
  if (removed.ok) localStorage.setItem(BACK_FOR, accountId);
}

/**
 * Null when there is nothing to do, which is almost everyone: the sign-out
 * then goes out at once, as before. Otherwise a promise that settles within
 * LIMIT_MS, whatever the network does.
 * @param {string | null} token @param {string | undefined} accountId
 * @returns {Promise<void> | null}
 */
export function endOrderPushHere(token, accountId) {
  if (!token || !accountId || !granted()) return null;
  const stop = new AbortController();
  /** @type {ReturnType<typeof setTimeout>} */
  let timer;
  const limit = /** @type {Promise<void>} */ (
    new Promise((resolve) => {
      timer = setTimeout(() => {
        stop.abort();
        resolve();
      }, LIMIT_MS);
    })
  );
  const work = endHere(token, accountId, stop.signal).catch(() => {});
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

/** She is back on the browser she signed out of: turn it on again.
 * @param {string} accountId */
export async function bringOrderPushBack(accountId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- picks a code path; it is never painted
    if (localStorage.getItem(BACK_FOR) !== accountId) return;
    const sub = granted() ? await currentSubscription() : null;
    if (sub) await api.post(ROW, sub.toJSON());
    localStorage.removeItem(BACK_FOR);
  } catch {
    // Kept for the next time she opens the site; until then the orders page
    // shows the switch off, which is true.
  }
}
