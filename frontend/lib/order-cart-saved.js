// @ts-check
/**
 * Module:   order-cart-saved
 * Purpose:  Keep the buyer's picks on a business page through a reload, a
 *           back-swipe or a visit to another page, the way Wolt's saved
 *           basket does: one cart per business, kept on this browser only.
 * Touches:  browser localStorage `meh_cart_<producerId>`, one entry per
 *           business, written on every change she makes and removed when the
 *           order is sent or the cart is emptied. Two tabs on one business:
 *           the last write wins and the other tab follows it
 *           (isSavedCartChange, read by lib/use-order-cart.js).
 * Does NOT: decide what is still orderable. A saved cart is passed through
 *           lib/order-cart.js `keepOrderable` against the menu read now, so a
 *           product that sold out or left the menu drops out on restore. What
 *           the last menu read dropped is kept beside the picks (`off`,
 *           noteUnavailable), for the header, which reads no menu.
 *           Never saves anything about her: no name, phone or address. Beside
 *           the keys and quantities it holds the price the menu showed for each
 *           line (`seen`, lib/cart-changes.js, MEH-4467).
 *           Every write announces itself (notifyClientStore), so the header's
 *           cart link and /cart follow a change made on a business page.
 * Related:  lib/use-order-cart.js (reads and writes it),
 *           lib/saved-cart-server.js (a signed-in buyer's server copy, Refs MEH-4069),
 *           components/public/OrderSheet.jsx (clears it once the order is sent),
 *           lib/use-saved-carts.js (every cart at once: the header and /cart)
 * History:  buyer order journey research 30/11/2026, gap 2; MEH-4069
 *           follow-up 14/12/2026 (listSavedCarts, addToSavedCart, notify: the
 *           cart page); MEH-4467 27/12/2026 (`seen`)
 */

import { MAX_LINES, MAX_QTY_PER_ITEM, setQty } from "@/lib/order-cart-picks";
import { notifyClientStore } from "@/lib/use-client-store";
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
 * Whether a `storage` event (another tab wrote) is about this business's cart;
 * a null key means that everything was cleared.
 * @param {{ key: string | null }} event
 * @param {string} producerId
 */
export function isSavedCartChange(event, producerId) {
  return event.key === null || event.key === savedCartKey(producerId);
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
    // unreadable or garbled cart: no saved picks
    return null;
  }
}

/**
 * The price the menu showed for each saved line when she last saw it (MEH-4467);
 * empty for a cart saved before, or when storage cannot be read.
 * @param {string} producerId
 * @returns {Record<string, number>}
 */
export function readSeen(producerId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read with the menu, for a toast only: nothing in the page is drawn from it
    const seen = JSON.parse(localStorage.getItem(savedCartKey(producerId)) ?? "null")?.seen;
    return seen && typeof seen === "object" ? seen : {};
  } catch {
    // unreadable or garbled cart: no lines counted as seen
    return {};
  }
}

/**
 * Keep the snapshot on a cart that is already saved. The cart itself does not
 * change, so its age stays and nothing is announced.
 * @param {string} producerId
 * @param {Record<string, number>} seen
 */
export function saveSeen(producerId, seen) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- written back at once, never drawn
    const saved = JSON.parse(localStorage.getItem(savedCartKey(producerId)) ?? "null");
    if (saved?.picks) localStorage.setItem(savedCartKey(producerId), JSON.stringify({ ...saved, seen }));
  } catch {
    // Not kept: the next visit has nothing to compare with.
  }
}

/** The snapshot of the lines that stay, for a cart written again. */
function seenFor(/** @type {string} */ producerId, /** @type {Record<string, number>} */ picks) {
  const seen = Object.entries(readSeen(producerId)).filter(([key]) => key in picks);
  return seen.length > 0 ? { seen: Object.fromEntries(seen) } : {};
}

/**
 * Save the picks for this business; an empty cart removes the entry.
 * Return whether the browser accepted the storage change.
 * @param {string} producerId
 * @param {Record<string, number>} picks
 * @param {number} [now]
 */
export function saveCart(producerId, picks, now = Date.now()) {
  mirrorCart(producerId, picks); // Refs MEH-4069: the reminder's server copy
  try {
    if (Object.keys(picks).length === 0) localStorage.removeItem(savedCartKey(producerId));
    else writeEntry(producerId, { picks, at: now }, stillOff(producerId, picks));
  } catch {
    // Storage full or blocked (private mode): the cart still works for this
    // visit, as it did before it was saved.
    return false;
  } finally {
    notifyClientStore();
  }
  return true;
}

/**
 * The line keys the last menu read found no longer orderable.
 * @param {string} producerId
 * @returns {string[]}
 */
function readOff(producerId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- read by a write, and by listSavedCarts for the header badge (see there)
    const { off } = JSON.parse(localStorage.getItem(savedCartKey(producerId)) ?? "{}");
    return Array.isArray(off) ? off : [];
  } catch {
    // unreadable or garbled cart: no lines marked as gone
    return [];
  }
}

/**
 * What stays noted as gone when `picks` is saved: more of a line means she
 * just picked it somewhere it is on sale (a search card), so it is back.
 * @param {string} producerId
 * @param {Record<string, number>} picks
 */
function stillOff(producerId, picks) {
  const before = readSavedCart(producerId) ?? {};
  return readOff(producerId).filter((key) => !(picks[key] > (before[key] ?? 0)));
}

/**
 * The saved lines the last menu read found gone, with their quantities. The
 * page does not show them, so a write of what it shows must carry them along.
 * @param {string} producerId
 * @returns {Record<string, number>}
 */
export function unavailableLines(producerId) {
  const picks = readSavedCart(producerId) ?? {};
  return Object.fromEntries(readOff(producerId).filter((key) => key in picks).map((key) => [key, picks[key]]));
}

/**
 * @param {string} producerId
 * @param {{ picks: Record<string, number>, at: number }} cart
 * @param {string[]} off  kept only for keys still in the cart
 */
function writeEntry(producerId, { picks, at }, off) {
  const gone = off.filter((key) => key in picks);
  localStorage.setItem(savedCartKey(producerId), JSON.stringify({ picks, at, ...(gone.length ? { off: gone } : {}), ...seenFor(producerId, picks) }));
}

/**
 * Note what a menu read found: the saved lines that are not in `orderable`
 * can no longer be ordered. They stay saved, and their age is unchanged.
 * @param {string} producerId
 * @param {Record<string, number>} orderable  the saved lines that still are
 * @returns {boolean} true when a line is gone that was not noted before
 */
export function noteUnavailable(producerId, orderable) {
  const picks = readSavedCart(producerId);
  if (!picks) return false;
  const off = Object.keys(picks).filter((key) => !(key in orderable));
  const before = readOff(producerId);
  const fresh = off.some((key) => !before.includes(key));
  if (!fresh && off.length === before.length) return false;
  try {
    // eslint-disable-next-line no-restricted-syntax -- read inside a write
    const { at } = JSON.parse(localStorage.getItem(savedCartKey(producerId)) ?? "{}");
    writeEntry(producerId, { picks, at }, off);
  } catch {
    return fresh; // storage blocked or full: she is still told
  }
  notifyClientStore();
  return fresh;
}

/** @param {string} producerId */
export function clearSavedCart(producerId) {
  mirrorCart(producerId, {}); // Refs MEH-4069
  try {
    localStorage.removeItem(savedCartKey(producerId));
  } catch {
    // Storage blocked: the caller hears the cart is still there.
    return false;
  } finally {
    notifyClientStore();
  }
  return true;
}

/**
 * Add `qty` of one line to a business's saved cart, inside the same limits
 * as the business page (MAX_LINES lines, MAX_QTY_PER_ITEM of one line): a
 * product added from outside the business page (search results). The menu is
 * checked when the business page restores the cart, as for any saved cart.
 * @param {string} producerId
 * @param {string} key line key (product id, or product~variant)
 * @param {number} [qty]
 * @returns {Record<string, number>} the picks now saved
 */
export function addToSavedCart(producerId, key, qty = 1) {
  const current = readSavedCart(producerId) ?? {};
  const next = setQty(current, { id: key, qty: (current[key] ?? 0) + qty });
  if (next !== current) saveCart(producerId, next);
  return next;
}

/**
 * Put back a line that was just taken out, in the place it had, into the cart
 * as it is saved now (another tab may have changed it since). A line that is
 * there again already keeps the quantity it has.
 * @param {string} producerId
 * @param {{ key: string, qty: number, at: number }} line
 * @returns {boolean} false when it could not be saved
 */
export function restoreCartLine(producerId, { key, qty, at }) {
  const lines = Object.entries(readSavedCart(producerId) ?? {});
  if (lines.some(([k]) => k === key)) return true;
  if (lines.length >= MAX_LINES) return false;
  lines.splice(at, 0, [key, qty]);
  return saveCart(producerId, Object.fromEntries(lines));
}

/**
 * @typedef {{ producerId: string, picks: Record<string, number>, at: number, off: string[] }} SavedCart
 */

/**
 * Every cart saved in this browser, the most recently changed first. A cart
 * older than SAVED_CART_MAX_AGE_MS is removed on the way, as readSavedCart
 * does for one business.
 * @param {number} [now]
 * @returns {SavedCart[]}
 */
export function listSavedCarts(now = Date.now()) {
  /** @type {SavedCart[]} */
  const carts = [];
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) {
      const producerId = key.slice(PREFIX.length);
      const picks = readSavedCart(producerId, now);
      if (!picks) continue;
      // eslint-disable-next-line no-restricted-syntax -- read only by the header badge, absolute over an icon drawn at its full size, and by /cart, which shows a skeleton until the browser has read the carts
      const at = Number(JSON.parse(localStorage.getItem(key) ?? "{}").at);
      carts.push({ producerId, picks, at, off: readOff(producerId) });
    }
  } catch {
    // Storage blocked: no carts.
  }
  return carts.sort((a, b) => b.at - a.at);
}
