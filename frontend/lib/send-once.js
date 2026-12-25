// @ts-check
/**
 * Module:   send-once
 * Purpose:  Sends an order so that the server recognises it when it comes
 *           again. The answer to a sent order can get lost (a dropped
 *           connection, a server error after it was saved): the buyer reads
 *           that it is not clear whether it was sent, while the order exists.
 *           The key therefore belongs to what is sent, not to the open
 *           window: the same order sent again, after closing the sheet, after
 *           a reload or from a second tab, carries the same key and stays one
 *           order. Another cart, time or address gets a new key, so an edited
 *           order never comes back as the old one. Every unsettled order keeps
 *           its own key: one edited, sent, and changed back is still the first
 *           one, and two tabs with two carts do not erase each other's.
 * Touches:  localStorage `meh_send_<kind>_<producerId>`: a list of the unsettled
 *           sends, each with its key, when it was made and a short number
 *           computed from the content. Never the content itself (it holds a
 *           name, a phone and an address). With storage blocked the same is
 *           kept in memory, until a reload.
 * Does NOT: decide that two orders are the same; the server does, by the key,
 *           for the same phone and business
 *           (backend/app/services/product_order_create.py `_replayed`): for
 *           10 minutes it answers with the first order, later it refuses and
 *           says that the order was already sent.
 * Blind spot: details typed differently after a reload (another spelling of
 *           the name) are another order here.
 * Related:  components/public/OrderSheet.jsx, components/public/CustomRequestSheet.jsx
 * History:  MEH-4467 (creation, 24/12/2026)
 */

import { nationalFor } from "@/lib/phone";

const PREFIX = "meh_send_";
const DAY_MS = 86_400_000;
/** The same basket a day later is a new order, not a lost answer. */
export const SEND_KEY_MAX_AGE_MS = DAY_MS;

/** More unsettled orders than this at one business: the oldest goes. */
const MAX_KEPT = 10;

const HASH_START = 5381;
const HASH_STEP = 33;

/** @type {Map<string, string>} */
const memory = new Map();

/** Tests only: what a reload does to this module. */
export const forgetSendMemory = () => memory.clear();

/** @typedef {{ key: string, at: number, what: string }} Kept one unsettled send */

/** @param {string} slot @returns {Kept[]} */
function readKept(slot) {
  try {
    // Memory holds only what the storage refused, so it is the newer one.
    // eslint-disable-next-line no-restricted-syntax -- read when she taps send; never painted
    const list = JSON.parse(memory.get(slot) ?? localStorage.getItem(slot) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** @param {string} slot @param {Kept[]} list */
function writeKept(slot, list) {
  memory.delete(slot);
  const text = JSON.stringify(list);
  try {
    if (list.length === 0) localStorage.removeItem(slot);
    else localStorage.setItem(slot, text);
  } catch {
    // Blocked or full: the copy in memory holds until a reload.
    memory.set(slot, text);
  }
}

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
 * What makes two sends the same order. Left out: the WhatsApp code (a second
 * try may need a fresh one), how the phone is written, and the order in which
 * the products were picked.
 * @param {any} body
 */
function whatIsSent(body) {
  const items = (body.items ?? []).map((/** @type {any} */ item) => JSON.stringify(item)).toSorted();
  return numberOf(JSON.stringify({ ...body, code: undefined, items, phone: nationalFor(body.phone, "mobile") ?? body.phone }));
}

const CONFLICT = 409;
const SERVER_ERROR = 500;

/**
 * Post `body` with its `idempotency_key`. The key is dropped once the server
 * settled the matter: it answered with the order, or refused with a 409,
 * which it does only after it looked for an order under this key. Any other
 * failure keeps the key, since an earlier try may have been saved.
 * @template {{ producer_id: string }} Body
 * @template Result
 * @param {{ kind: "order" | "manual" | "custom", body: Body, now?: number }} what `kind`: two kinds never share a key
 * @param {(body: Body & { idempotency_key: string }) => Promise<Result>} post
 * @returns {Promise<Result>}
 */
export async function sendOnce({ kind, body, now = Date.now() }, post) {
  const slot = `${PREFIX}${kind}_${body.producer_id}`;
  const what = whatIsSent(body);
  // `abs`: a device clock moved back must not keep a key for ever.
  const kept = readKept(slot).filter((one) => Math.abs(now - one.at) < SEND_KEY_MAX_AGE_MS);
  const same = kept.find((one) => one.what === what);
  const key = same?.key ?? crypto.randomUUID();
  if (!same) writeKept(slot, [...kept, { key, at: now, what }].slice(-MAX_KEPT));
  // Other orders may still be waiting for their answer: only this key goes.
  const settle = () => writeKept(slot, readKept(slot).filter((one) => one.key !== key));
  try {
    const result = await post({ ...body, idempotency_key: key });
    settle();
    return result;
  } catch (error) {
    if (/** @type {any} */ (error)?.response?.status === CONFLICT) settle();
    throw error;
  }
}

/**
 * A send that ended with no answer, or with a server error: the order may
 * have been saved. Any other refusal means that it was not.
 * @param {{ status: number } | undefined} response
 */
export function answerLost(response) {
  return !response || response.status >= SERVER_ERROR;
}
