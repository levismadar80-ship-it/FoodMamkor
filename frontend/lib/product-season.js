// @ts-check
/**
 * Module:   product-season
 * Purpose:  The first and the last day a product is sold: what the owner's
 *           form sends, whether the two are the wrong way round, and whether
 *           the season is over.
 * Does NOT: draw the dates (components/dashboard/ProductSeasonField.jsx), or
 *           say what a buyer sees (lib/product-weekdays.js).
 * Related:  lib/product-form.js,
 *           backend/app/services/product_weekdays.py (the refusal).
 * History:  Moved out of ProductSeasonField.jsx, unchanged, so that lib/ does
 *           not import a component (MEH-4467).
 */
import { hasSeason } from "@/lib/product-weekdays";

/** Whether the form's last day is before its first. @param {Record<string, any>} f */
export function seasonBackwards(f) {
  return Boolean(f.available_from && f.available_until && f.available_until < f.available_from);
}

/** The form's two dates as the API takes them: empty is null. @param {Record<string, any>} f */
export function seasonPayload(f) {
  return { available_from: f.available_from || null, available_until: f.available_until || null };
}

/** The season is over: the product is off the page. @param {any} product @param {string} today YYYY-MM-DD */
export function seasonOver(product, today) {
  return hasSeason(product) && Boolean(product.available_until) && product.available_until < today;
}
