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
 *           "mehamakor.order_push_back" (the account it comes back for) and
 *           "mehamakor.order_push_end" (the account whose sign-out the server
 *           has not confirmed yet; asked again until it answers) · Cache
 *           Storage "order-push" (the same wait, for public/sw.js: it cannot
 *           read localStorage, and until then it shows an order without the
 *           buyer's name). Each is best effort: with storage blocked the
 *           request still goes out.
 * Does NOT: unsubscribe the browser itself: the favorite-business alerts share
 *           that one subscription (OrdersPushRow). Does NOT run when a session
 *           only expires: the same person is still there. Never throws, and
 *           the sign-out does not wait for it.
 * Related:  lib/auth-context.js (calls both), OrdersPushRow (waits for the
 *           return, forgets it when she turns the switch off, and
 *           drops the unfinished end when she turns it on),
 *           backend/app/routers/business_push.py
 * History:  Refs MEH-4650 (creation, 27/12/2026)
 */

import api from "@/lib/api";
import { setPushOffHere } from "@/lib/app-badge";
import { currentPushSubscription } from "@/lib/push";

const ROW = "/producers/me/push-subscription";
const BACK_FOR = "mehamakor.order_push_back";
const END_FOR = "mehamakor.order_push_end";

// public/sw.js reads the same two names.
const HOLD_CACHE = "order-push";
const HOLD_KEY = "/order-push-ended";

// Each key is written by its own name: BrowserStorageKeys.test.js reads them.
/** @param {string} accountId */
function keepEnd(accountId) {
  try {
    localStorage.setItem(END_FOR, accountId);
  } catch {
    // Storage blocked: only the later retry is lost.
  }
}

/** @param {string} accountId */
function keepReturn(accountId) {
  try {
    localStorage.setItem(BACK_FOR, accountId);
  } catch {
    // Storage blocked: only the later return is lost.
  }
}

/** Until the server confirms, an order that still arrives names nobody. */
async function holdName() {
  try {
    await (await caches.open(HOLD_CACHE)).put(HOLD_KEY, new Response("1"));
  } catch {
    // No Cache Storage here.
  }
}

function granted() {
  const win = /** @type {any} */ (globalThis);
  return win.Notification?.permission === "granted" && "serviceWorker" in (win.navigator ?? {});
}

/** @param {string | undefined} accountId unknown when the site never learned who she is */
async function endHere(accountId) {
  let held = Promise.resolve();
  try {
    const sub = granted() ? await currentPushSubscription() : null;
    if (!sub) {
      await orderPushEndSettled();
      return;
    }
    // Written before the request: offline, a timeout or a closed page leaves it
    // for the next try (settleOrderPushHere).
    keepEnd(accountId ?? "");
    held = holdName(); // not waited for: the page may be closing
    // Not lib/api.js: the session is ending, and a refresh there could bring it
    // back. The address in the body is what the server goes by. keepalive: it
    // still goes out when she closes the tab.
    const res = await fetch("/api/producers/me/push-subscription/sign-out", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "omit",
      keepalive: true,
      // The return after a new sign-in waits its turn behind this request.
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ endpoint: sub.endpoint, account_id: accountId }),
    });
    // Busy or broken for now: ask again later. Any other refusal is final.
    if (!res.ok && (res.status >= 500 || res.status === 408 || res.status === 429)) return;
    const { subscribed } = res.ok ? await res.json() : { subscribed: false };
    if (subscribed && accountId) keepReturn(accountId);
    await held;
    await orderPushEndSettled();
  } catch {
    // Offline: signing out goes on.
  } finally {
    await held; // a later step in line must not be overtaken by this write
  }
}

/** Nothing is left to end: the server confirmed it, or this browser's
 * notification was just turned on for whoever is signed in now. */
export async function orderPushEndSettled() {
  try {
    localStorage.removeItem(END_FOR);
  } catch {
    // Storage blocked: nothing was kept in it.
  }
  try {
    await caches.delete(HOLD_CACHE);
  } catch {
    // No Cache Storage here.
  }
}

/** A sign-out the server never confirmed is asked for again. */
async function finishEnd() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- picks a code path; it is never painted
    const waiting = localStorage.getItem(END_FOR);
    if (waiting !== null) await endHere(waiting || undefined);
  } catch {
    // Storage blocked: nothing was kept in it.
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
    const sub = granted() ? await currentPushSubscription() : null;
    if (sub) {
      await api.post(ROW, sub.toJSON());
      await orderPushEndSettled(); // the row is hers now: an older sign-out must not end it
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

/** On every visit and when the connection returns: first finish a sign-out
 * that did not reach the server, then, if she is back on the browser she
 * signed out of, turn it on again.
 * @param {string | undefined} accountId nobody signed in: only the first part */
export function settleOrderPushHere(accountId) {
  last = last.then(finishEnd);
  if (accountId) last = last.then(() => bringBack(accountId));
}

/** Settles when a return that is under way has landed. */
export const orderPushReturned = () => last;
