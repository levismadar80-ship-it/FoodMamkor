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
 *           miss it.
 * Related:  backend/app/routers/saved_carts.py, lib/order-cart-saved.js
 *           (calls it on every save and clear)
 * History:  Refs MEH-4069 (creation, 14/12/2026)
 */

import api from "@/lib/api";

// A +/− burst becomes one write: the last picks win.
const DEBOUNCE_MS = 1500;
/** @type {Map<string, ReturnType<typeof setTimeout>>} */
const pending = new Map();

function signedIn() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- decides whether to send a write after a tap; nothing on screen reads it
    return typeof globalThis.window !== "undefined" && localStorage.getItem("token") !== null;
  } catch {
    return false;
  }
}

/**
 * @param {string} producerId
 * @param {Record<string, number>} picks  empty = the cart was emptied or sent
 */
export function mirrorCart(producerId, picks) {
  if (!producerId || !signedIn()) return;
  const waiting = pending.get(producerId);
  if (waiting) clearTimeout(waiting);
  const empty = Object.keys(picks).length === 0;
  const write = () => {
    pending.delete(producerId);
    const call = empty
      ? api.delete(`/users/me/saved-carts/${producerId}`)
      : api.put(`/users/me/saved-carts/${producerId}`, { picks });
    call.catch(() => {});
  };
  // A cleared cart (an order was sent) goes at once: the page may navigate
  // away before a timer fires, and a stale server copy would remind her.
  if (empty) write();
  else pending.set(producerId, setTimeout(write, DEBOUNCE_MS));
}
