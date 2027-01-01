// @ts-check
/**
 * Module:   saved-cart-server
 * Purpose:  For a signed-in buyer, send each change of a saved cart to the
 *           server too (Refs MEH-4069), so one reminder email can be sent
 *           about a cart she left, if she asked for it.
 * Touches:  PUT / DELETE /users/me/saved-carts/{producerId}.
 * Does NOT: read anything back: the browser's copy (lib/order-cart-saved.js)
 *           stays what the page shows. Signed out, it does nothing. A failed
 *           write is dropped: the cart still works, only the reminder may
 *           miss it. Without her consent the server keeps nothing (backend
 *           services/cart_reminder.save), so the writes are harmless then.
 * Related:  backend/app/routers/saved_carts.py, lib/order-cart-saved.js
 *           (calls it on every save and clear)
 * History:  Refs MEH-4069 (creation, 14/12/2026)
 */

import api from "@/lib/api";

// Not lib/buyer-order hasSavedLogin: that module is the order page's, and the
// root layout reaches this file through the cart badge (RouteMessagesScope).
function signedIn() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to pick a code path; it is never painted
    return localStorage.getItem("token") !== null;
  } catch {
    // cannot read: treated as signed out, so the cart stays on this device only
    return false;
  }
}

// A +/− burst becomes one write: the last picks win.
const DEBOUNCE_MS = 1500;
/** @type {Map<string, { timer: ReturnType<typeof setTimeout>, write: () => void }>} */
const pending = new Map();

// Leaving the page (another tab, the app closed, a link) sends what is
// waiting now, so a last tap is not lost to the debounce.
function flushAll() {
  for (const { timer, write } of [...pending.values()]) {
    clearTimeout(timer);
    write();
  }
}
let listening = false;
function listenForLeave() {
  if (listening || typeof document === "undefined") return;
  listening = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushAll();
  });
  globalThis.addEventListener?.("pagehide", flushAll);
}

/**
 * @param {string} producerId
 * @param {Record<string, number>} picks  empty = the cart was emptied or sent
 */
export function mirrorCart(producerId, picks) {
  if (!producerId || !signedIn()) return;
  const waiting = pending.get(producerId);
  if (waiting) clearTimeout(waiting.timer);
  const empty = Object.keys(picks).length === 0;
  const write = () => {
    pending.delete(producerId);
    // Not a favorites toggle: the path is the cart mirror (one-owner-per-job
    // reads «/users/me/saved» as one), so it is built before the call.
    const path = `/users/me/saved-carts/${producerId}`;
    const call = empty ? api.delete(path) : api.put(path, { picks });
    call.catch(() => { /* the cart stays saved in this browser; lib/api.js reported a 5xx or a lost answer to Sentry */ });
  };
  // A cleared cart (an order was sent) goes at once: the page may navigate
  // away before a timer fires, and a stale server copy would remind her.
  if (empty) write();
  else {
    listenForLeave();
    pending.set(producerId, { timer: setTimeout(write, DEBOUNCE_MS), write });
  }
}
