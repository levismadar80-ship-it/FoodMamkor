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
 * Touches:  localStorage `meh_send_<kind>_<producerId>_<number>`: one entry for
 *           each unsettled send, with its key and when it was made. The number
 *           is computed from the content and is never the content itself (it
 *           holds a name, a phone and an address). An entry each, not one list:
 *           two tabs that send at the same moment write two entries, so
 *           neither can overwrite the other's. With storage blocked the same
 *           is kept in memory, until a reload.
 * Does NOT: decide that two orders are the same; the server does, by the key,
 *           for the same phone and business
 *           (backend/app/services/product_order_create.py `_replayed`): for
 *           10 minutes it answers with the first order, later it refuses and
 *           says that the order was already sent.
 * Blind spot: the same order sent from two tabs at the same moment gets one key
 *           through Web Locks (Safari 15.4, Chrome 69, Firefox 96 and later);
 *           an older browser can still make two there. Details typed
 *           differently after a reload (another spelling of the name) are
 *           another order here.
 * Related:  components/public/OrderSheet.jsx, components/public/CustomRequestSheet.jsx,
 *           lib/create-once.js (every other form that adds a row)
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

/** @typedef {{ key: string, at: number }} Kept one unsettled send */

/**
 * The send kept under `name`; null when there is none, when it is too old, or
 * when the stored value is not one (an unreadable value never stops an order).
 * @param {string} name @param {number} now @returns {Kept | null}
 */
function readKept(name, now) {
  try {
    // Memory holds only what the storage refused, so it is the newer one.
    // eslint-disable-next-line no-restricted-syntax -- read when she taps send; never painted
    const one = JSON.parse(memory.get(name) ?? localStorage.getItem(name) ?? "null");
    // `abs`: a device clock moved back must not keep a key for ever.
    const usable = typeof one?.key === "string" && one.key !== "" && Math.abs(now - one.at) < SEND_KEY_MAX_AGE_MS;
    return usable ? one : null;
  } catch {
    // unreadable or garbled record: a new send key, which the server treats as a new send
    return null;
  }
}

/** @param {string} name */
function dropKept(name) {
  memory.delete(name);
  try {
    localStorage.removeItem(name);
  } catch {
    // Blocked: there was nothing in it.
  }
}

/** @param {string} name @param {Kept} one */
function writeKept(name, one) {
  const text = JSON.stringify(one);
  try {
    localStorage.setItem(name, text);
    memory.delete(name);
  } catch {
    // Blocked or full: the copy in memory holds until a reload.
    memory.set(name, text);
  }
}

/** @param {string} slot */
function namesIn(slot) {
  const names = new Set(memory.keys());
  try {
    for (let i = 0; i < localStorage.length; i += 1) names.add(localStorage.key(i) ?? "");
  } catch {
    // Blocked: only the memory holds sends.
  }
  return [...names].filter((name) => name.startsWith(slot));
}

/**
 * Drop what is too old or unreadable, and the oldest above the limit.
 * @param {string} slot @param {number} now
 */
function tidyKept(slot, now) {
  /** @type {any} */
  const kept = [];
  for (const name of namesIn(slot)) {
    const one = readKept(name, now);
    if (one) kept.push({ name, at: one.at });
    else dropKept(name);
  }
  // .sort(), not .toSorted(): Chrome before 110 and Firefox before 115 have no toSorted.
  kept.sort((a, b) => a.at - b.at);
  for (const { name } of kept.slice(0, Math.max(0, kept.length - MAX_KEPT))) dropKept(name);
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
 * try may need a fresh one), the total the form showed (a try whose answer was
 * lost must find its order also after the price changed), how the phone is written, and the order in which
 * the products were picked.
 * @param {any} body
 */
function whatIsSent(body) {
  const items = (body.items ?? []).map((/** @type {any} */ item) => JSON.stringify(item));
  items.sort();
  return numberOf(JSON.stringify({ ...body, code: undefined, expected_total_agorot: undefined, items, phone: nationalFor(body.phone, "mobile") ?? body.phone }));
}

/**
 * Run `pick` while no other tab runs one for the same `name`: two tabs that
 * send the same order at the same moment then read and write one key, not two.
 * A browser without Web Locks, or one that refuses them, runs it unguarded.
 * @param {string} name @param {() => string} pick @returns {Promise<string>}
 */
async function oneTabAtATime(name, pick) {
  if (typeof navigator === "undefined" || !navigator.locks) return pick();
  try {
    return await navigator.locks.request(name, async () => pick());
  } catch {
    return pick();
  }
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
 * @param {{ kind: string, body: Body, now?: number }} what `kind`: two kinds never share a key
 * @param {(body: Body & { idempotency_key: string }) => Promise<Result>} post
 * @returns {Promise<Result>}
 */
export async function sendOnce({ kind, body, now = Date.now() }, post) {
  const slot = `${PREFIX}${kind}_${body.producer_id}`;
  const name = `${PREFIX}${kind}_${body.producer_id}_${whatIsSent(body)}`;
  const key = await oneTabAtATime(name, () => {
    const same = readKept(name, now);
    if (same) return same.key;
    const fresh = crypto.randomUUID();
    writeKept(name, { key: fresh, at: now });
    tidyKept(slot, now);
    return fresh;
  });
  // Another tab may have started this order again meanwhile: only this key goes.
  const settle = () => {
    if (readKept(name, now)?.key === key) dropKept(name);
  };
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
