// @ts-check
/**
 * Module:   order-push-sign-out
 * Purpose:  A deliberate sign-out also ends «התראה על הזמנה חדשה» on this
 *           browser: the notification names a buyer, and the next person at
 *           the device is not the business. When the same person signs in
 *           again here, it comes back by itself, so she does not stop hearing
 *           about orders without knowing.
 * Touches:  POST /producers/me/push-subscription and its /sign-out · the
 *           browser's push subscription (read) · localStorage
 *           "mehamakor.order_push_back" (the account it comes back for).
 * Does NOT: unsubscribe the browser itself: the favorite-business alerts share
 *           that one subscription (OrdersPushRow). Does NOT run when a session
 *           only expires: the same person is still there. Never throws, and
 *           the sign-out does not wait for it.
 * Related:  lib/auth-context.js (calls both), OrdersPushRow (waits for the
 *           return, forgets it when she turns the switch off),
 *           backend/app/routers/business_push.py
 * History:  Refs MEH-4650 (creation, 27/12/2026)
 */

import api from "@/lib/api";
import { setPushOffHere } from "@/lib/app-badge";

const ROW = "/producers/me/push-subscription";
const BACK_FOR = "mehamakor.order_push_back";

function granted() {
  const win = /** @type {any} */ (globalThis);
  return win.Notification?.permission === "granted" && "serviceWorker" in (win.navigator ?? {});
}

async function currentSubscription() {
  const reg = await navigator.serviceWorker.getRegistration("/sw.js");
  return reg ? reg.pushManager.getSubscription() : null;
}

/** @param {string | undefined} accountId unknown when the site never learned who she is */
async function endHere(accountId) {
  try {
    const sub = granted() ? await currentSubscription() : null;
    if (!sub) return;
    // Not lib/api.js: the session is ending, and a refresh there could bring it
    // back. The address in the body is what the server goes by. keepalive: it
    // still goes out when she closes the tab.
    const res = await fetch(`/api${ROW}/sign-out`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      keepalive: true,
      // The return after a new sign-in waits its turn behind this request.
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ endpoint: sub.endpoint, account_id: accountId }),
    });
    const { subscribed } = await res.json();
    if (res.ok && subscribed && accountId) localStorage.setItem(BACK_FOR, accountId);
  } catch {
    // Offline, or storage blocked: signing out goes on.
  }
}

/** She turned the switch off herself: nothing comes back on its own. */
export function forgetOrderPushReturn() {
  try {
    localStorage.removeItem(BACK_FOR);
  } catch {
    // Storage blocked: nothing was kept in it.
  }
}

/** @param {string} accountId */
async function bringBack(accountId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- picks a code path; it is never painted
    if (localStorage.getItem(BACK_FOR) !== accountId) return;
    const sub = granted() ? await currentSubscription() : null;
    if (sub) {
      await api.post(ROW, sub.toJSON());
      setPushOffHere(false);
    }
    forgetOrderPushReturn();
  } catch {
    // Kept for the next time she opens the site; until then the orders page
    // shows the switch off, which is true.
  }
}

// One after the other: a quick sign-out and sign-in must not overtake each
// other, or the late answer would undo the newer one.
let last = Promise.resolve();

/** @param {string | undefined} accountId */
export function endOrderPushHere(accountId) {
  last = last.then(() => endHere(accountId));
}

/** She is back on the browser she signed out of: turn it on again.
 * @param {string} accountId */
export function bringOrderPushBack(accountId) {
  last = last.then(() => bringBack(accountId));
}

/** Settles when a return that is under way has landed. */
export const orderPushReturned = () => last;
