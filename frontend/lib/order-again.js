// @ts-check
/**
 * Module:   order-again
 * Purpose:  «להזמין שוב» and «לשנות את ההזמנה» (MEH-4125): carry an order's lines from its status page
 *           to the business page, where they fill the cart again — the items
 *           still on the menu are added, the rest are named, not dropped
 *           silently (Wolt «Order again», Amazon «Buy it again»). The same
 *           hand-off serves «לשנות את ההזמנה» on an order still waiting for
 *           the business, after it is cancelled (`canChangeOrder`).
 * Touches:  browser sessionStorage `meh_order_again`, one entry, read once by
 *           the business page and removed on read.
 * Does NOT: price or validate anything — lib/order-cart.js `pickedLine`
 *           decides what is still orderable, and the order route re-checks
 *           every line when the order is sent.
 * Related:  lib/use-order-cart.js (consumes the stash),
 *           app/[locale]/order/[id]/OrderStatusClient.jsx (the button)
 * History:  MEH-3764 (creation); MEH-4572 (add-ons re-matched by name); MEH-4125 (`canChangeOrder`: the same
 *           hand-off after cancelling an order that waits for an answer);
 *           MEH-4467 (`repeat`: the new order replaces a weekly one)
 */

import { MAX_LINES, MAX_QTY_PER_ITEM, pickedLine } from "@/lib/order-cart";
import { forgetGift, forgetRepeat, noteGift, noteRepeat } from "@/lib/repeat-mark";
import { lineKey, orderLineName, splitKey } from "@/lib/product-variants";
import { groupsOf } from "@/lib/dish-choice"; // MEH-4572

const KEY = "meh_order_again";
// A stash older than this is from another visit: ignore it.
const MAX_AGE_MS = 30 * 60 * 1000;
// MEH-4572: the most option ids one order line may carry (OrderLineIn.option_ids).
const MAX_OPTIONS_PER_LINE = 40;

/** Statuses after which there is nothing left to do but order again. */
const FINISHED_STATUSES = Object.freeze(["handed", "cancelled", "declined", "expired", "no_show"]);

/**
 * @typedef {{ group: string, name: string, qty?: number }} PickedOption  MEH-4572: as copied on the order line
 * @typedef {{ product_id?: string | null, variant_id?: string | null, name: string, variant_name?: string | null, options?: PickedOption[], qty: number }} OrderLine
 * @typedef {{ key: string | null, qty: number, name: string, options?: PickedOption[] }} StashLine  key null = the product was deleted; options = the add-ons, matched by name on today's menu
 * @typedef {"again" | "change"} StashReason  why the lines travel: «להזמין שוב», or MEH-4125's «לשנות את ההזמנה»
 * @typedef {{ producerId: string, lines: StashLine[], at: number, reason: StashReason }} OrderAgainStash
 */

/**
 * A finished order's lines as cart keys, each with the name it was ordered
 * under. A line whose product was deleted since (product_id null) keeps its
 * name and no key, so the business page can say it was not added.
 * @param {OrderLine[]} items
 * @returns {StashLine[]}
 */
export function orderAgainLines(items) {
  return (items ?? []).map((line) => ({
    key: stillExists(line) ? lineKey(/** @type {string} */ (line.product_id), line.variant_id ?? null) : null,
    qty: Math.min(MAX_QTY_PER_ITEM, Math.max(1, Math.floor(line.qty) || 1)),
    name: orderLineName(line),
    ...(line.options?.length ? { options: line.options } : {}),
  }));
}

/**
 * MEH-4572: the line's key with its add-ons found on today's menu by group
 * and option name (the order keeps names, not ids). null when one of them is
 * gone; pickedLine then judges whether the choice still fits.
 * @param {StashLine} line
 * @param {Map<string, any>} byId
 * @returns {string | null}
 */
function keyWithOptions(line, byId) {
  if (!line.key || !Array.isArray(line.options) || line.options.length === 0) return line.key;
  const { productId, variantId } = splitKey(line.key);
  const groups = groupsOf(byId.get(productId));
  /** @type {string[]} */
  const ids = [];
  for (const picked of line.options) {
    if (!picked) return null;
    const option = groups.find((g) => g.name === picked.group)?.options.find((o) => o.name === picked.name);
    if (!option) return null;
    // The stash is read back from sessionStorage: bound the count it claims.
    const n = Math.min(MAX_OPTIONS_PER_LINE, Math.max(1, Math.floor(Number(picked.qty)) || 1));
    for (let i = 0; i < n; i += 1) ids.push(option.id);
  }
  return lineKey(productId, variantId, ids);
}

/**
 * A line still points at what was ordered: its product exists, and if it was
 * ordered in a size or flavour, that variant too. A variant deleted since
 * leaves variant_id null but variant_name set — re-adding the bare product
 * would put something else in the cart (fresh review).
 * @param {OrderLine} line
 */
function stillExists(line) {
  return Boolean(line.product_id) && !(line.variant_name && !line.variant_id);
}

/**
 * Whether the order page offers «להזמין שוב»: the order is over and at least
 * one of its products still exists.
 * @param {{ status: string, items?: OrderLine[] }} order
 */
export function canOrderAgain(order) {
  return FINISHED_STATUSES.includes(order.status) && (order.items ?? []).some(stillExists);
}

/**
 * MEH-4125: whether the order page offers «לשנות את ההזמנה» — cancel it and
 * open the menu with the same lines. Only while the business has not answered
 * (Uber Eats offers «cancel and order again» only before the store accepts):
 * after that it may already be preparing. `can_cancel` is the server's word
 * that a cancel would go through, and one of its products must still exist.
 * @param {{ status: string, can_cancel?: boolean, items?: OrderLine[] }} order
 */
export function canChangeOrder(order) {
  return order.status === "pending" && Boolean(order.can_cancel) && (order.items ?? []).some(stillExists);
}

/**
 * Keep the order's lines for the business page to pick up.
 * @param {string} producerId
 * @param {OrderLine[]} items
 * @param {StashReason} [reason]
 * @param {boolean} [repeat]  the new order opens with the weekly repeat ticked
 * @param {boolean} [gift]  MEH-4876: the new order opens as a gift
 * @returns {boolean} false when storage is unavailable (private mode). «להזמין
 *   שוב» then opens an empty cart, as any other link would; «לשנות את ההזמנה»
 *   does not cancel, since the lines would be lost (MEH-4125 review).
 */
export function stashOrderAgain(producerId, items, reason = "again", repeat = false, gift = false) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ producerId, lines: orderAgainLines(items), at: Date.now(), reason, ...(repeat ? { repeat } : {}), ...(gift ? { gift } : {}) }));
    return true;
  } catch {
    // full quota: answers false, so the order form gets no lines to prefill
    return false;
  }
}

/** Drop a stash that must not be used: the cancel it was waiting on was refused. */
export function clearOrderAgain() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

/**
 * Read and remove the stash, if it is for this business and fresh.
 * @param {string} producerId
 * @returns {OrderAgainStash | null}
 */
export function takeOrderAgain(producerId) {
  try {
    // eslint-disable-next-line no-restricted-syntax -- hand-off state between two steps of one flow (login, claim, pending action); read when the step runs, never painted at load
    const raw = sessionStorage.getItem(KEY);
    if (raw === null) return null;
    const stash = JSON.parse(raw);
    if (stash?.producerId !== producerId) return null;
    sessionStorage.removeItem(KEY);
    if (typeof stash.at !== "number" || Date.now() - stash.at > MAX_AGE_MS) return null;
    if (!Array.isArray(stash.lines)) return null;
    if (stash.repeat === true) noteRepeat(producerId);
    else forgetRepeat(); // this order replaces no weekly one
    if (stash.gift === true) noteGift(producerId);
    else forgetGift();
    return { producerId, lines: stash.lines, at: stash.at, reason: stash.reason === "change" ? "change" : "again" };
  } catch {
    // garbled or unreadable stash: a fresh order form
    return null;
  }
}

/**
 * Merge the stash into the cart against the live menu. A line is added when
 * its product (and variant) is still on the menu and in stock; otherwise its
 * name goes to `skipped`. A quantity already in the cart is kept if higher.
 * @param {Record<string, number>} current  the cart's picks now
 * @param {StashLine[]} lines
 * @param {import("@/lib/order-cart").MenuProduct[]} products  the live menu
 * @returns {{ picks: Record<string, number>, added: number, skipped: string[] }}
 */
export function applyOrderAgain(current, lines, products) {
  const byId = new Map(products.map((p) => [p.id, p]));
  /** @type {Record<string, number>} */
  const picks = { ...current };
  /** @type {string[]} */
  const skipped = [];
  let added = 0;
  for (const line of lines) {
    const key = keyWithOptions(line, byId);
    const fits = key && pickedLine(byId, key) && (key in picks || Object.keys(picks).length < MAX_LINES);
    if (!fits || !key) {  // (the key test narrows the type for the write below)
      if (!skipped.includes(line.name)) skipped.push(line.name);
      continue;
    }
    picks[key] = Math.min(MAX_QTY_PER_ITEM, Math.max(picks[key] ?? 0, line.qty));
    added += 1;
  }
  return { picks, added, skipped };
}
