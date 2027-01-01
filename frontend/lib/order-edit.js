// @ts-check
/**
 * Module:   order-edit
 * Purpose:  The rules of «לשנות» on an order that was taken on: which menu
 *           products can be added to it, what the order would cost after the
 *           change, and the body the server gets.
 * Touches:  GET the business's order menu; PUT
 *           /producers/me/product-orders/{id}/lines (editOrderLines).
 * Does NOT: decide the price. The server does (services/product_order_edit.py);
 *           the sum here is what the form shows before saving.
 * Related:  components/dashboard/orders/OrderEditDialog.jsx
 * History:  Refs MEH-3962 (creation, 26/12/2026; from Shopify's order edit)
 */

import api from "@/lib/api";
import { reachedPercent } from "@/lib/order-cart";
import { loadMenuForOwner, toPayAgorot } from "@/lib/product-orders";
import { lineKey, variantsOf } from "@/lib/product-variants";
import { ORDER_ACCEPTED_STATUSES } from "@/lib/server-lists";

/** The statuses whose order can change (the server's EDITABLE_STATUSES). */
const EDITABLE = new Set(ORDER_ACCEPTED_STATUSES);

/** @typedef {{ key: string, productId: string, variantId: string | null, name: string, priceAgorot: number, estimate: boolean, qty: number }} AddedLine */
/** @typedef {import("@/lib/manual-free-lines").FreeLine} FreeLine */
/** @typedef {{ qtys: Record<string, number>, added: AddedLine[], free: FreeLine[] }} Draft */

/** A request outside the menu has a price and no lines, so nothing to edit. @param {any} order */
export function canEditLines(order) {
  return EDITABLE.has(order.status) && !order.is_custom && order.items.every((/** @type {any} */ line) => line.id);
}

/** Every line at the quantity it has now. @param {any} order @returns {Draft} */
export function startDraft(order) {
  return { qtys: Object.fromEntries(order.items.map((/** @type {any} */ l) => [l.id, l.qty])), added: [], free: [] };
}

/** @param {any} product @param {any} order */
function fitsOrder(product, order) {
  if (!product.in_stock) return false;
  // The age declaration is the buyer's to make, not the business's.
  if (product.contains_alcohol && !order.age_declared) return false;
  if (order.fulfilment === "shipping" && !product.ships) return false;
  // A dish with a choice that must be made cannot be added from a plain list.
  return !(product.option_groups ?? []).some((/** @type {any} */ g) => g.min_select > 0);
}

/**
 * The menu products (each size its own entry) that can be added, without the
 * ones already on the order: their quantity is changed on their own line.
 * @param {any[]} products @param {any} order @param {AddedLine[]} added
 * @returns {AddedLine[]}
 */
export function addableLines(products, order, added) {
  const plain = order.items.filter((/** @type {any} */ l) => l.product_id && (l.options ?? []).length === 0);
  const taken = new Set([
    ...plain.map((/** @type {any} */ l) => lineKey(l.product_id, l.variant_id)),
    ...added.map((l) => l.key),
  ]);
  return products
    .filter((p) => fitsOrder(p, order))
    .flatMap((p) => {
      const variants = variantsOf(p).filter((v) => v.in_stock);
      const sizes = variantsOf(p).length > 0 ? variants : [null];
      return sizes.map((v) => ({
        key: lineKey(p.id, v?.id),
        productId: p.id,
        variantId: v?.id ?? null,
        name: v ? `${p.name} · ${v.name}` : p.name,
        priceAgorot: v?.price_agorot ?? p.price_max_agorot,
        // The menu says it per size: exact with a price of its own, unless weighed.
        estimate: v ? v.price_is_estimate : p.price_is_estimate,
        qty: 1,
      }));
    })
    .filter((l) => !taken.has(l.key));
}

/** Whether anything differs from the order as it is. @param {any} order @param {Draft} draft */
export function isChanged(order, draft) {
  return draft.added.length + draft.free.length > 0 || order.items.some((/** @type {any} */ l) => draft.qtys[l.id] !== l.qty);
}

/** Whether no product would be left. @param {Draft} draft */
export function isEmptied(draft) {
  return draft.added.length + draft.free.length === 0 && Object.values(draft.qtys).every((qty) => qty === 0);
}

/** Today's price of a size, or of the product without sizes. @param {any} product @param {string | null | undefined} variantId */
function sizePrice(product, variantId) {
  const sizes = variantsOf(product);
  if (sizes.length === 0) return product.price_max_agorot;
  return sizes.find((v) => v.id === variantId)?.price_agorot ?? 0;
}

/** One unit's price before its add-ons: today's, or the lower one the line was sold at. @param {any} line @param {number} today */
function soldAt(line, today) {
  const addons = (line.options ?? []).reduce((/** @type {number} */ s, /** @type {any} */ o) => s + o.price_agorot * (o.qty ?? 1), 0);
  return Math.min(today, line.unit_price_agorot - addons);
}

/**
 * What the deal takes off a product's lines, never on top of a lower price a
 * line was sold at. The server's rule: product_multi_buy.py _set_savings and _step_savings.
 * @param {any} product @param {{ qty: number, each: number, today: number }[]} lines
 */
function savingAgorot(product, lines) {
  const deal = product.multi_buy;
  const priced = deal ? lines.filter((l) => l.each * deal.qty >= deal.price_agorot) : lines;
  const units = priced.reduce((s, l) => s + l.qty, 0);
  if (deal) {
    const sets = Math.floor(units / deal.qty);
    const worth = priced.reduce((s, l) => s + l.qty * l.each, 0);
    return sets === 0 ? 0 : Math.floor((worth * sets * deal.qty) / units) - sets * deal.price_agorot;
  }
  const percent = reachedPercent(product, units);
  if (percent === 0) return 0;
  return Math.floor(priced.reduce((s, l) => s + l.qty * Math.max(0, l.each * 100 - l.today * (100 - percent)), 0) / 100);
}

/**
 * What «3 ב-100» or a percent from a quantity takes off a product whose
 * quantity the draft changes, now and after it. The server's rule: product_order_edit.py _reprice_deals.
 * @param {any} order @param {Draft} draft @param {any[]} products the menu; without it a changed product shows no deal
 */
function savingChange(order, draft, products) {
  const own = (/** @type {string} */ id) => order.items.filter((/** @type {any} */ l) => l.product_id === id);
  const changed = new Set([
    ...draft.added.map((l) => l.productId),
    ...order.items.filter((/** @type {any} */ l) => l.product_id && draft.qtys[l.id] !== l.qty).map((/** @type {any} */ l) => l.product_id),
  ]);
  return [...changed].reduce((sum, id) => {
    const before = own(id).reduce((/** @type {number} */ s, /** @type {any} */ l) => s + (l.discount_agorot ?? 0), 0);
    const product = products.find((p) => p.id === id);
    if (!product) return sum - before;
    const picked = [
      ...own(id).map((/** @type {any} */ l) => {
        const today = sizePrice(product, l.variant_id);
        return { qty: draft.qtys[l.id], today, each: soldAt(l, today) };
      }),
      ...draft.added.filter((l) => l.productId === id).map((l) => {
        const today = sizePrice(product, l.variantId);
        return { qty: l.qty, today, each: today };
      }),
    ];
    return sum + savingAgorot(product, picked) - before;
  }, 0);
}

/** By how much the products' sum moves, in agorot. @param {any} order @param {Draft} draft @param {any[]} [products] the business's menu */
export function changeAgorot(order, draft, products = []) {
  const kept = order.items.reduce((/** @type {number} */ sum, /** @type {any} */ l) => sum + (draft.qtys[l.id] - l.qty) * l.unit_price_agorot, 0);
  const added = draft.added.reduce((sum, l) => sum + l.qty * l.priceAgorot, 0);
  return kept + added + draft.free.reduce((sum, l) => sum + l.qty * l.priceAgorot, 0) - savingChange(order, draft, products);
}

/**
 * What the buyer pays after the change. An order that grows to the sum delivery
 * is free from stops paying it, and one that shrinks keeps its fee. The
 * server's rule: product_order_edit.py _free_the_delivery.
 * @param {any} order @param {Draft} draft @param {any[]} products
 * @param {number | null} freeAbove from loadFreeAbove
 */
export function totalAfter(order, draft, products, freeAbove) {
  const change = changeAgorot(order, draft, products);
  const before = order.items.reduce((/** @type {number} */ sum, /** @type {any} */ l) => sum + l.qty * l.unit_price_agorot - (l.discount_agorot ?? 0), 0);
  const freed = change > 0 && freeAbove !== null && before + change >= freeAbove;
  return toPayAgorot(order) + change - (freed ? order.delivery_fee_agorot : 0);
}

/**
 * The final price was set and a line priced as an estimate changed: only the
 * business knows what it costs now, and the server asks for it.
 * @param {any} order @param {Draft} draft
 */
export function needsFinalPrice(order, draft) {
  if ((order.final_total_agorot ?? null) === null) return false;
  return draft.added.some((l) => l.estimate) || order.items.some((/** @type {any} */ l) => l.price_is_estimate && draft.qtys[l.id] !== l.qty);
}

/** @param {any} order @param {Draft} draft @param {number | null} finalAgorot */
export function editBody(order, draft, finalAgorot) {
  return {
    // The order this form was opened on: the server refuses the edit when it changed since.
    seen: order.items.map((/** @type {any} */ l) => ({ line_id: l.id, qty: l.qty })),
    keep: order.items
      .filter((/** @type {any} */ l) => draft.qtys[l.id] > 0)
      .map((/** @type {any} */ l) => ({ line_id: l.id, qty: draft.qtys[l.id] })),
    items: draft.added.map((l) => ({ product_id: l.productId, ...(l.variantId ? { variant_id: l.variantId } : {}), qty: l.qty })),
    free_items: draft.free.map((l) => ({ name: l.name, qty: l.qty, unit_price_agorot: l.priceAgorot })),
    ...(finalAgorot === null ? {} : { final_total_agorot: finalAgorot }),
  };
}

/** @param {string} orderId @param {ReturnType<typeof editBody>} body @returns {Promise<any>} the updated order */
export async function editOrderLines(orderId, body) {
  const { data } = await api.put(`/producers/me/product-orders/${orderId}/lines`, body);
  return data;
}

/** The products' sum that frees this order's delivery, or null. @param {any} order @returns {Promise<number | null>} */
export async function loadFreeAbove(order) {
  if (!order.delivery_fee_agorot) return null;
  const { data } = await api.get(`/producers/me/product-orders/${order.id}/free-delivery`);
  return data.free_above_agorot ?? null;
}

/** The business's products as its order menu lists them. @param {string} producerId */
export async function loadAddable(producerId) {
  return (await loadMenuForOwner(producerId)).products;
}
