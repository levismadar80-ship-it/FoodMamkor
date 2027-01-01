// @ts-check
/**
 * Module:   product-variants
 * Purpose:  The pure rules the business page and the order cart share about a
 *           product's sizes or flavours: the cart key of a line, the variant a
 *           line means, the «מ-X ₪» price and which variants can be picked.
 * Touches:  Nothing — pure functions.
 * Does NOT: price an order. The server stores the price
 *           (backend/app/services/product_variants.py); the cart only mirrors
 *           it so the bar shows the same sum.
 * Related:  lib/order-cart.js (picks keyed by lineKey), components/public/
 *           RowOrderControl.jsx (the choice), components/dashboard/
 *           ProductVariantsField.jsx (the owner's list)
 * History:  MEH-3617 (creation); MEH-4572 (add-on ids in the line key)
 */

import { agorotToShekels } from "@/lib/money";

const SEP = "~";
const OPTION_SEP = "."; // MEH-4572: between option ids (UUIDs) in a key

/**
 * The cart key of one line: the product id alone, `{product}~{variant}`, and
 * with add-ons (MEH-4572) `{product}~{variant or empty}~{id.id.id}`, the ids
 * sorted and one per unit picked, so the same choices make the same line.
 * @param {string} productId
 * @param {string | null | undefined} [variantId]
 * @param {string[]} [optionIds]
 */
export function lineKey(productId, variantId, optionIds = []) {
  const base = variantId ? `${productId}${SEP}${variantId}` : productId;
  if (optionIds.length === 0) return base;
  const ids = [...optionIds].sort().join(OPTION_SEP);
  return `${productId}${SEP}${variantId ?? ""}${SEP}${ids}`;
}

/**
 * @param {string} key
 * @returns {{ productId: string, variantId: string | null, optionIds: string[] }}
 */
export function splitKey(key) {
  const [productId, variantId = "", options = ""] = key.split(SEP);
  return {
    productId,
    variantId: variantId || null,
    optionIds: options ? options.split(OPTION_SEP) : [],
  };
}

/**
 * A product's variants, or an empty list. The shape is the API's
 * (ProductVariantOut / OrderMenuVariantOut), so the callers type it.
 * @param {any} product
 * @returns {any[]}
 */
export function variantsOf(product) {
  return Array.isArray(product?.variants) ? product.variants : [];
}

/**
 * Whether the buyer must pick a variant: only when there are two or more.
 * One variant is applied without a choice (MEH-3617).
 * @param {any} product
 */
export function needsChoice(product) {
  return variantsOf(/** @type {any} */ (product)).length > 1;
}

/**
 * The variant a cart line names, or the single one applied silently.
 * @param {any} product
 * @param {string | null} variantId
 * @returns {any | null}
 */
export function variantFor(product, variantId) {
  const variants = variantsOf(product);
  if (variantId) return variants.find((v) => v.id === variantId) ?? null;
  return variants.length === 1 ? variants[0] : null;
}

/**
 * The price a business page product shows when it has variants (shekels):
 * with one variant, that variant's price; with two or more, the lowest of the
 * ones in stock (all of them when none is), and `from` when they differ, so
 * the page reads «מ-X ₪». A variant without a price counts at the product's.
 * A variant with no number at all (no price, none on the product) forces
 * `from`, so one priced size never reads as the price of all (MEH-3968).
 * Null without variants, or when none has a price of its own (the product's
 * own price is shown as before), or when there is no number at all (MEH-3617).
 * @param {any} product
 * @returns {{ shekels: number, from: boolean } | null}
 */
export function variantPrice(product) {
  const all = variantsOf(product);
  if (all.length === 0) return null;
  const inStock = all.filter((v) => v.in_stock);
  const variants = inStock.length ? inStock : all;
  // None has a price of its own: each is sold at the product's price, range
  // included, so the product's own price is shown as before.
  if (variants.every((v) => typeof v.price_agorot !== "number")) return null;
  const base = product.price_min === null || product.price_min === undefined ? null : Number(product.price_min);
  const prices = /** @type {number[]} */ (variants
    .map((v) => (typeof v.price_agorot === "number" ? agorotToShekels(v.price_agorot) : base))
    .filter((p) => typeof p === "number" && Number.isFinite(p)));
  if (!prices.length) return null;
  const low = Math.min(...prices);
  // MEH-3968: a size left with no number (no price of its own, none on the
  // product) is unknown, not absent. Dropping it made the one priced size the
  // flat price of every size; «מ-» says only what is known.
  const unpriced = prices.length < variants.length;
  return { shekels: low, from: unpriced || low !== Math.max(...prices) };
}

/** @typedef {{ price_agorot: number, regular_agorot: number, ends_at?: string, percent?: number | null, sizes?: { id: string, price_agorot: number, regular_agorot: number }[] | null }} Sale */

/**
 * The product's sale while it runs. A page cached before it ended still
 * carries it: past its end an order is charged the regular price, so the page
 * shows that one too.
 * @param {{ sale?: Sale | null }} product @param {Date} now
 * @returns {Sale | null}
 */
export function runningSale(product, now) {
  return product.sale && Date.parse(String(product.sale.ends_at)) > now.getTime() ? product.sale : null;
}

/**
 * What one size costs now: its sale price, its own, or null when it sells at
 * the product's price.
 * @param {any} product @param {any} size @param {Date} now
 * @returns {number | null}
 */
export function sizeAgorotNow(product, size, now) {
  const onSale = runningSale(product, now)?.sizes?.find((s) => s.id === size.id);
  return onSale?.price_agorot ?? (typeof size.price_agorot === "number" ? size.price_agorot : null);
}

/** Whether the sale price is of the cheapest of several («מ-»). @param {any} product @param {Sale} sale */
export function saleFrom(product, sale) {
  const inStock = variantsOf(product).filter((v) => v.in_stock).map((v) => v.id);
  const sizes = (sale.sizes ?? []).filter((s) => inStock.length === 0 || inStock.includes(s.id));
  return new Set(sizes.map((s) => s.price_agorot)).size > 1;
}

/**
 * The names as one line under the product («קטנה · גדולה»).
 * @param {any} product
 */
export function variantNamesLine(product) {
  return variantsOf(/** @type {any} */ (product))
    .map((/** @type {{ name: string }} */ v) => v.name)
    .join(" · ");
}

// The words alone, one space between them and around them, so «קטן» is not found
// inside «קטנה», nor «5 ק״ג» inside «1.5 ק״ג». «6 יחידות» in the size's name is
// «6 יח'» in what the business wrote.
const words = (/** @type {string} */ text) =>
  ` ${text.replace(/(יח)(?:ידות|['׳’])/g, "$1").replace(/(?![.,/]\d)[^\p{L}\p{N}]+/gu, " ").trim()} `;

// The row cuts the description after two lines, about 30 letters each on a phone.
const ROW_SHOWS = 60;

/**
 * That line in a list whose row already shows the description: empty when the
 * description opens with the same sizes, so they are not said twice. Any size
 * not said there in full, or said where the row is cut, keeps the line.
 * @param {any} product
 */
export function rowVariantNames(product) {
  const names = variantsOf(product).map((/** @type {{ name: string }} */ v) => words(v.name));
  const said = words((product.description ?? "").slice(0, ROW_SHOWS));
  const repeated = names.length > 0 && said.startsWith(names[0]) && names.every((name) => said.includes(name));
  return repeated ? "" : variantNamesLine(product);
}

/**
 * How many units the cart holds of a product, or of one of its sizes, over
 * every line (MEH-4572: one size can sit on several lines with different
 * add-ons, and daily stock counts them together).
 * @param {Record<string, number>} picks
 * @param {string} productId
 * @param {string | null} [variantId] undefined = every size
 * @param {string} [exceptKey] a line to leave out (the one being edited)
 */
export function pickedOf(picks, productId, variantId, exceptKey) {
  let sum = 0;
  for (const [key, qty] of Object.entries(picks)) {
    if (key === exceptKey) continue;
    const k = splitKey(key);
    if (k.productId !== productId) continue;
    if (variantId !== undefined && k.variantId !== variantId) continue;
    sum += qty;
  }
  return sum;
}

/**
 * An order line as people read it: «{product} · {variant}», or the product,
 * and the add-ons she picked after it in brackets (MEH-4572):
 * «שקשוקה · זוגית (אבוקדו ×2, בלי בצל)». Names are the copies stored with the
 * order (MEH-3617), so a later menu edit does not rewrite it.
 * @param {{ name: string, variant_name?: string | null, options?: { name: string, qty?: number }[] | null }} line
 */
export function orderLineName(line) {
  const base = line.variant_name ? `${line.name} · ${line.variant_name}` : line.name;
  const picked = optionsText(line.options ?? []);
  return picked ? `${base} (${picked})` : base;
}

/**
 * «אבוקדו ×2, בלי בצל»: each add-on once, with its count when over one.
 * @param {{ name: string, qty?: number }[]} options
 */
export function optionsText(options) {
  // A no-break space keeps «×2» with its name when the line wraps.
  return options.map((o) => ((o.qty ?? 1) > 1 ? `${o.name}\u00a0×${o.qty}` : o.name)).join(", ");
}
