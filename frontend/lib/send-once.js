// @ts-check
/**
 * Module:   send-once
 * Purpose:  The key that lets the server recognise the same order sent again.
 *           The answer to a sent order can get lost (a dropped connection, a
 *           server error after it was saved): the buyer reads «did not go
 *           through» while the order exists. The key therefore belongs to
 *           what is sent, not to the open window: the same order sent again,
 *           after closing the sheet, after a reload or from a second tab,
 *           carries the same key and stays one order. Another cart, time or
 *           address gets a new key, so an edited order never comes back as
 *           the old one.
 * Touches:  localStorage `meh_send_<kind>_<producerId>`: the key, when it was
 *           made and a short number computed from the content. Never the
 *           content itself (it holds a name, a phone and an address).
 * Does NOT: decide that two orders are the same; the server does, by the key,
 *           for the same phone and business and for 10 minutes
 *           (backend/app/services/product_order_create.py REPLAY_WINDOW).
 * Related:  components/public/OrderSheet.jsx, components/public/CustomRequestSheet.jsx
 * History:  MEH-4467 (creation, 24/12/2026)
 */

const PREFIX = "meh_send_";
const MINUTE_MS = 60_000;
/** Under the server's 10 minutes: an older key would be refused, not matched. */
const KEEP_MINUTES = 9;
export const SEND_KEY_MAX_AGE_MS = KEEP_MINUTES * MINUTE_MS;

const HASH_START = 5381;
const HASH_STEP = 33;

/**
 * A short number for a text (djb2): equal texts give equal numbers, and the
 * text cannot be read back from it.
 * @param {string} text
 */
function numberOf(text) {
  let hash = HASH_START;
  for (let i = 0; i < text.length; i += 1) hash = (Math.imul(hash, HASH_STEP) ^ (text.codePointAt(i) ?? 0)) >>> 0;
  return `${text.length}.${hash}`;
}

/**
 * The body with its `idempotency_key`. The WhatsApp code is left out of the
 * comparison: a second try may need a fresh code for the same order.
 * @template {{ producer_id: string }} Body
 * @param {string} kind "order" | "custom": two kinds never share a key
 * @param {Body} body
 * @param {number} [now]
 * @returns {Body & { idempotency_key: string }}
 */
export function withSendKey(kind, body, now = Date.now()) {
  const content = { .../** @type {any} */ (body), code: undefined };
  const what = numberOf(JSON.stringify(content));
  const slot = `${PREFIX}${kind}_${body.producer_id}`;
  let key = null;
  try {
    // eslint-disable-next-line no-restricted-syntax -- read when she taps send; never painted
    const kept = JSON.parse(localStorage.getItem(slot) ?? "null");
    if (kept?.what === what && now - kept.at < SEND_KEY_MAX_AGE_MS) key = kept.key;
  } catch {
    // Unreadable: a fresh key.
  }
  if (typeof key !== "string") {
    key = crypto.randomUUID();
    try {
      localStorage.setItem(slot, JSON.stringify({ key, at: now, what }));
    } catch {
      // Storage full: this send still has its own key.
    }
  }
  return { ...body, idempotency_key: key };
}

const SERVER_ERROR = 500;

/**
 * A send that ended with no answer, or with a server error: the order may
 * have been saved. Any other refusal means that it was not.
 * @param {{ status: number } | undefined} response
 */
export function answerLost(response) {
  return !response || response.status >= SERVER_ERROR;
}

/**
 * The server answered with the order: the next one, even an equal one, is new.
 * @param {string} kind
 * @param {string} producerId
 */
export function forgetSendKey(kind, producerId) {
  try {
    localStorage.removeItem(`${PREFIX}${kind}_${producerId}`);
  } catch {
    // Nothing kept.
  }
}
