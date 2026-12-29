// @ts-check
/**
 * Module:   daily-stock
 * Purpose:  Daily stock on the buyer's side: how many of a product or variant
 *           are left on each offered day (the menu's `stock` rows), the most
 *           she can pick, the «נשארו N» line, and the slots whose day still
 *           has room for everything in her cart.
 * Does NOT: refuse an order — the server does, on the same Israel day
 *           (backend/app/services/product_daily_stock.py::refuse_over_limit).
 *           A product with no row has no limit.
 * Related:  components/public/OrderStepper.jsx (the cap and the line),
 *           components/public/OrderSheet.jsx (the slots),
 *           lib/product-weekdays.js (the same filter for the days it is made)
 * History:  Daily stock (Fischgrund bakery, 27/11/2026; creation)
 */

import { israelDay } from "@/lib/order-basics";
import { lineKey, splitKey } from "@/lib/product-variants";
import { productSlots } from "@/lib/product-weekdays";
import SHARED from "@/lib/server-constants.json";

// The buyer sees «נשארו N» at or below this (services/product_daily_stock.py
// LOW_STOCK_AT).
export const LOW_STOCK_AT = SHARED.order_low_stock_at;

/**
 * Units left of one product (variantId null: across its variants) or one
 * variant on one day; null = no limit.
 * @param {{ stock?: { day: string, product_id: string, variant_id?: string | null, left: number }[] }} menu
 * @param {{ day: string, productId: string, variantId?: string | null }} at
 */
export function leftOn(menu, { day, productId, variantId = null }) {
  const row = (menu.stock ?? []).find(
    (r) => r.day === day && r.product_id === productId && (r.variant_id ?? null) === (variantId ?? null),
  );
  return row ? row.left : null;
}

/**
 * The most of a line she can pick on any offered day: the product's and the
 * variant's limits both apply. null = no limit on any day. Only days the
 * product itself can be ordered for count; when there are none, every offered
 * day does, and the order sheet names the product that has no day.
 * @param {any} menu
 * @param {string} productId
 * @param {string | null} [variantId]
 * @param {Date} [now]
 */
export function mostLeft(menu, productId, variantId = null, now = new Date()) {
  const product = (menu.products ?? []).find((/** @type {any} */ p) => p.id === productId);
  const own = product ? productSlots(menu, product, now) : [];
  const offered = own.length > 0 ? own : (menu.slots ?? []);
  const days = [...new Set(offered.map((/** @type {any} */ s) => israelDay(s.start)))];
  /** @type {number | null} */
  let best = null;
  let limited = false;
  for (const day of days) {
    const whole = leftOn(menu, { day, productId });
    const variant = variantId ? leftOn(menu, { day, productId, variantId }) : null;
    const room = minOf(whole, variant);
    if (room === null) return null; // a day with no limit: no cap at all
    limited = true;
    best = best === null ? room : Math.max(best, room);
  }
  return limited ? best : null;
}

/** @param {number | null} a @param {number | null} b */
function minOf(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/**
 * What of a product is left to order on one day: the product itself (false
 * when it is sold out), and which of its sizes still are.
 * @param {any} menu
 * @param {any} product a menu product
 * @param {string} day
 * @returns {{ open: boolean, variants: any[] }}
 */
export function soldOn(menu, product, day) {
  const inStock = (product.variants ?? []).filter((/** @type {any} */ v) => v.in_stock);
  const variants = inStock.filter((/** @type {any} */ v) => leftOn(menu, { day, productId: product.id, variantId: v.id }) !== 0);
  const open = leftOn(menu, { day, productId: product.id }) !== 0 && (inStock.length === 0 || variants.length > 0);
  return { open, variants: open ? variants : [] };
}

/**
 * Whether every line of the cart fits on `day`: each variant under its own
 * limit, each product under its limit summed over its variants.
 * @param {any} menu
 * @param {Record<string, number>} picks
 * @param {string} day
 * @returns {{ productId: string, variantId: string | null, left: number } | null} the first line that does not fit, or null
 */
export function shortOn(menu, picks, day) {
  /** @type {Map<string, number>} */
  const perProduct = new Map();
  /** @type {Map<string, number>} MEH-4572: one size over its add-on lines */
  const perVariant = new Map();
  for (const [key, qty] of Object.entries(picks)) {
    const { productId, variantId } = splitKey(key);
    perProduct.set(productId, (perProduct.get(productId) ?? 0) + qty);
    if (variantId) perVariant.set(lineKey(productId, variantId), (perVariant.get(lineKey(productId, variantId)) ?? 0) + qty);
  }
  for (const [vKey, qty] of perVariant) {
    const { productId, variantId } = splitKey(vKey);
    const vLeft = leftOn(menu, { day, productId, variantId: /** @type {string} */ (variantId) });
    if (vLeft !== null && qty > vLeft) return { productId, variantId, left: vLeft };
  }
  for (const [productId, qty] of perProduct) {
    const left = leftOn(menu, { day, productId });
    if (left !== null && qty > left) return { productId, variantId: null, left };
  }
  return null;
}

/**
 * The slots on days with room for the whole cart, and — when there are none —
 * the line to name (on the day it has the most room).
 * @template {{ start: string }} S
 * @param {S[]} offered
 * @param {any} menu
 * @param {Record<string, number>} picks
 */
export function stockSlots(offered, menu, picks) {
  const slots = offered.filter((s) => shortOn(menu, picks, israelDay(s.start)) === null);
  if (slots.length > 0 || offered.length === 0) return { slots, short: null };
  /** @type {{ productId: string, variantId: string | null, left: number } | null} */
  let short = null;
  for (const s of offered) {
    const miss = shortOn(menu, picks, israelDay(s.start));
    if (miss && (!short || miss.left > short.left)) short = miss;
  }
  return { slots, short };
}

/**
 * The sheet's line when no offered day has room for the cart: the line, and
 * the most of it she can still order on one day.
 * @param {{ productId: string, variantId: string | null, left: number }} short
 * @param {Map<string, any>} byId the menu's products by id
 * @param {(key: string, values?: any) => string} t order_sheet translator
 */
export function stockShortText(short, byId, t) {
  const name = shortName(short, byId);
  return short.left === 0 ? t("stock_sold_out", { name }) : t("stock_short", { name, count: short.left });
}

/**
 * «חלה» or «חלה · זיתים» — the line the sheet names.
 * @param {{ productId: string, variantId: string | null }} short
 * @param {Map<string, any>} byId
 */
export function shortName(short, byId) {
  const product = byId.get(short.productId);
  const variant = short.variantId ? (product?.variants ?? []).find((/** @type {any} */ v) => v.id === short.variantId) : null;
  return variant ? `${product?.name ?? ""} · ${variant.name}` : (product?.name ?? "");
}

/**
 * Take the named line out of the cart: the variant alone, or every line of
 * the product; close the sheet when nothing is left.
 * @param {{ productId: string, variantId: string | null }} short
 * @param {{ picks: Record<string, number>, onChange: (key: string, qty: number) => void, onClose: () => void }} cart
 */
export function removeShort(short, { picks, onChange, onClose }) {
  const keys = Object.keys(picks).filter((k) => {
    const { productId, variantId } = splitKey(k);
    return productId === short.productId && (!short.variantId || variantId === short.variantId);
  });
  keys.forEach((k) => onChange(k, 0));
  if (keys.length >= Object.keys(picks).length) onClose();
}

/**
 * A variant's stepper cap: its own room, and the product's room less what is
 * already picked of the product's other variants. null = no limit.
 * @param {number | null} variantLeft
 * @param {number | null} productLeft
 * @param {number} otherPicked
 */
export function variantCap(variantLeft, productLeft, otherPicked) {
  const fromProduct = productLeft === null ? null : Math.max(0, productLeft - otherPicked);
  return minOf(variantLeft, fromProduct);
}
