// @ts-check
/**
 * Module:   admin-product-price
 * Purpose:  The price rule of the admin product forms: «מ-» optional, «עד»
 *           only with «מ-», 1–10,000, «עד» not below «מ-». Shared by the add
 *           form (DraftProductsPanel) and the per-row price editor
 *           (AdminProductPriceButton), so the two cannot drift.
 * Does NOT: check the name (DraftProductsPanel does), or send anything.
 * Related:  components/ProductsSection.jsx validateProductForm (the owner's
 *           editor, same rule and the same message keys);
 *           backend/app/schemas/catalog.py AdminProductPriceIn (the server's).
 * History:  MEH-3943 (moved out of DraftProductsPanel, MEH-3973's rule).
 */
import SHARED from "@/lib/server-constants.json";

const PRICE_MAX = SHARED.product_price_max;

/**
 * @param {{ price_min: string, price_max: string }} f
 * @param {(key: string) => string} tErr
 * @returns {Record<string, string>}
 */
export function priceErrors(f, tErr) {
  /** @type {Record<string, string>} */
  const errors = {};
  const min = Number(f.price_min);
  if (f.price_min === "") {
    if (f.price_max !== "") errors.price_min = tErr("price_required");
  } else if (!(min >= SHARED.product_price_min)) errors.price_min = tErr("price_min_too_low");
  else if (min > PRICE_MAX) errors.price_min = tErr("price_too_high");
  if (f.price_max !== "") {
    const max = Number(f.price_max);
    if (max > PRICE_MAX) errors.price_max = tErr("price_too_high");
    else if (!errors.price_min && f.price_min !== "" && !(max >= min)) errors.price_max = tErr("price_max_below_min");
  }
  return errors;
}

/**
 * After a refused save: put the cursor in the first wrong field, so a screen
 * reader says its message and a phone scrolls to it.
 * @param {Record<string, string>} errors
 * @param {Array<[string, string]>} fields [error key, input id], in screen order
 */
export function focusFirstError(errors, fields) {
  const first = fields.find(([key]) => errors[key]);
  if (first) document.getElementById(first[1])?.focus();
}

/**
 * The body PUT …/price takes: both bounds as numbers or null.
 * @param {{ price_min: string, price_max: string }} f
 */
export function pricePayload(f) {
  return {
    price_min: f.price_min === "" ? null : Number(f.price_min),
    price_max: f.price_max === "" ? null : Number(f.price_max),
  };
}
