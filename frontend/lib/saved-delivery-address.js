// @ts-check
/**
 * Module:   saved-delivery-address
 * Purpose:  The one delivery address a signed-in buyer chose to keep in this
 *           browser for her next orders (the order sheet's «לשמור» box).
 * Touches:  localStorage key `mehamakor:delivery-address:v1:<account id>`.
 * Does NOT: guess an address from location or keep an order draft
 *           (order-cart-saved.js); nothing is sent to the server.
 * Related:  components/public/OrderSheet.jsx; lib/auth-context.js (sign-out
 *           and account deletion clear every saved address).
 */
import { notifyClientStore } from "@/lib/use-client-store";

/** @typedef {{ city: string, address: string }} DeliveryAddress */

const PREFIX = "mehamakor:delivery-address:v1:";
const CITY_MAX = 100;
const ADDRESS_MAX = 500;

/** @param {string} accountId */
const addressKey = (accountId) => `${PREFIX}${accountId}`;

/**
 * @param {unknown} value
 * @returns {DeliveryAddress | null}
 */
export function normalizeDeliveryAddress(value) {
  if (!value || typeof value !== "object") return null;
  const { city, address } = /** @type {{ city?: unknown, address?: unknown }} */ (value);
  if (typeof city !== "string" || typeof address !== "string") return null;
  const c = city.trim();
  const a = address.trim();
  return c && a && c.length <= CITY_MAX && a.length <= ADDRESS_MAX ? { city: c, address: a } : null;
}

/**
 * The stored text as is: a string is a stable snapshot for useStoredValue,
 * a parsed object would be a new one on every read.
 * @param {string} accountId
 * @returns {string | null}
 */
export function readSavedDeliveryAddressText(accountId) {
  if (!accountId) return null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- read only inside the order sheet, a dialog opened by a tap; nothing on the page moves
    return globalThis.localStorage.getItem(addressKey(accountId));
  } catch {
    return null;
  }
}

/**
 * @param {string | null} text
 * @returns {DeliveryAddress | null}
 */
export function parseSavedDeliveryAddress(text) {
  if (!text) return null;
  try {
    return normalizeDeliveryAddress(JSON.parse(text));
  } catch {
    return null;
  }
}

/** @param {string} accountId */
export function readSavedDeliveryAddress(accountId) {
  return parseSavedDeliveryAddress(readSavedDeliveryAddressText(accountId));
}

/**
 * @param {string} accountId
 * @param {unknown} value
 */
export function saveDeliveryAddress(accountId, value) {
  const cleaned = normalizeDeliveryAddress(value);
  if (!accountId || !cleaned) return false;
  try {
    globalThis.localStorage.setItem(addressKey(accountId), JSON.stringify(cleaned));
  } catch {
    return false;
  }
  notifyClientStore();
  return true;
}

/** @param {string} accountId */
export function forgetSavedDeliveryAddress(accountId) {
  if (!accountId) return false;
  try {
    globalThis.localStorage.removeItem(addressKey(accountId));
  } catch {
    return false;
  }
  notifyClientStore();
  return true;
}

/** Sign-out and account deletion: no address stays behind for the next
 *  person on this device, whichever account kept it. */
export function forgetAllSavedDeliveryAddresses() {
  try {
    const keys = [];
    for (let i = 0; i < globalThis.localStorage.length; i += 1) {
      const key = globalThis.localStorage.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) globalThis.localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing could have been kept either.
  }
}
