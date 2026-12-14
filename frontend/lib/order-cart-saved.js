// @ts-check
/**
 * Module:   order-cart-saved
 * Purpose:  Keep the buyer's picks on a business page through a reload, a
 *           back-swipe or a visit to another page, the way Wolt's saved
 *           basket does: one cart per business, kept on this browser only.
 * Touches:  browser localStorage `meh_cart_<producerId>`, one entry per
 *           business, written on every change she makes and removed when the
 *           order is sent or the cart is emptied. Two tabs on one business:
 *           the last write wins (no `storage` listener).
 * Does NOT: decide what is still orderable. A saved cart is passed through
 *           lib/order-cart.js `keepOrderable` against the menu read now, so a
 *           product that sold out or left the menu drops out on restore.
 *           Never saves anything but product keys and quantities: no name,
 *           phone or address.
 * Related:  lib/use-order-cart.js (reads and writes it),
 *           lib/saved-cart-server.js (a signed-in buyer's server copy, Refs MEH-4069),
 *           components/public/OrderSheet.jsx (clears it once the order is sent)
 * History:  buyer order journey research 30/11/2026, gap 2
 */

import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { mirrorCart } from "@/lib/saved-cart-server"; // Refs MEH-4069

const PREFIX = "meh_cart_";
// A cart older than this is from another week's menu: start empty.
const DAY_MS = 86_400_000;
const KEEP_DAYS = 7;
export const SAVED_CART_MAX_AGE_MS = KEEP_DAYS * DAY_MS;

/** @param {string} producerId */
function savedCartKey(producerId) {
  return `${PREFIX}${producerId}`;
}

/**
 * The picks saved for this business, or null when there are none, they are
 * too old, or storage cannot be read.
 * @param {string} producerId
 * @param {number} [now]
 * @returns {Record<string, number> | null}
 */
export function readSavedCart(producerId, now = Date.now()) {
  try {
    // Read in the same update as the menu (use-order-cart.js): the order
    // controls in the product rows and the order bar (`fixed bottom-0`,
    // floating over the page) already wait for that client read, so the
    // restored picks add no shift of their own.
    // eslint-disable-next-line no-restricted-syntax -- lands with the client-side menu read; the order bar floats over the page
    const raw = localStorage.getItem(savedCartKey(producerId));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved.at !== "number" || now - saved.at > SAVED_CART_MAX_AGE_MS) {
      localStorage.removeItem(savedCartKey(producerId));
      return null;
    }
    /** @type {Record<string, number>} */
    const picks = {};
    for (const [key, qty] of Object.entries(saved.picks ?? {})) {
      if (Object.keys(picks).length >= MAX_LINES) break;
      const n = Math.floor(Number(qty));
      if (typeof key === "string" && key && n >= 1) picks[key] = Math.min(n, MAX_QTY_PER_ITEM);
    }
    return Object.keys(picks).length > 0 ? picks : null;
  } catch {
    return null;
  }
}

/**
 * Save the picks for this business; an empty cart removes the entry.
 * @param {string} producerId
 * @param {Record<string, number>} picks
 * @param {number} [now]
 */
export function saveCart(producerId, picks, now = Date.now()) {
  mirrorCart(producerId, picks); // Refs MEH-4069: the reminder's server copy
  try {
    if (Object.keys(picks).length === 0) localStorage.removeItem(savedCartKey(producerId));
    else localStorage.setItem(savedCartKey(producerId), JSON.stringify({ picks, at: now }));
  } catch {
    // Storage full or blocked (private mode): the cart still works for this
    // visit, as it did before it was saved.
  }
}

/** @param {string} producerId */
export function clearSavedCart(producerId) {
  mirrorCart(producerId, {}); // Refs MEH-4069
  try {
    localStorage.removeItem(savedCartKey(producerId));
  } catch {
    // Nothing to clear.
  }
}
