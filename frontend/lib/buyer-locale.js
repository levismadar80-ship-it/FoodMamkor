// @ts-check
/**
 * Module:   buyer-locale
 * Purpose:  Tells the server which site a buyer orders from, so the emails
 *           about her order come in the language she read.
 * Does NOT: put it in the order's body: the server refuses a field it does not
 *           know, and on a release this page can be live minutes before the new
 *           server. A server that does not know `?locale=` ignores it.
 *           Does NOT send anything on the Hebrew site: Hebrew is the default.
 * Related:  lib/order-sheet.js sendOrder, lib/custom-request.js
 *           sendCustomRequest, backend/app/routers/product_order_buyer.py
 * History:  MEH-4467 (creation)
 */
import { routing } from "@/i18n/routing";

/**
 * The request options of an order: `?locale=en` on the English site, none on
 * the Hebrew one. A language added to i18n/routing.js is sent with no change.
 * @param {string} [locale] the page's language
 */
export function buyerLocaleOptions(locale) {
  return locale && locale !== routing.defaultLocale ? { params: { locale } } : {};
}
