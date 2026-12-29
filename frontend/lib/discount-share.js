// @ts-check
/**
 * Module:   discount-share
 * Purpose:  The ready message about a product's discount, for WhatsApp or to
 *           paste in Instagram: what the discount is, until when, and the link
 *           to the business page.
 * Touches:  nothing: pure text from the owner's saved product.
 * Does NOT: send anything (ShareMessageActions.jsx does, and the owner picks
 *           the chat), or decide whether the discount holds: it reads what the
 *           server says applies now (`sale`, `multi_buy`, `qty_discounts`).
 * Related:  components/dashboard/DiscountShare.jsx (the one caller),
 *           lib/weekly-menu-share.js (the same kind of message for the week).
 * History:  27/12/2026, refs MEH-4896 (creation).
 */

import { isolate } from "@/lib/bidi";
import { parseNaiveUtc } from "@/lib/dates";
import { SITE_URL } from "@/lib/env";
import { formatDate } from "@/lib/format-date";
import { formatAgorot } from "@/lib/money";
import { producerPath } from "@/lib/producer-path";

/**
 * The page the message links to, or null while customers can't open it.
 * `?src=wa` counts the visit as one that came from a message.
 * @param {{ status?: string | null, name?: string | null, slug?: string | null, id?: string | null, kind?: string | null }} profile
 */
export function discountSharePage(profile) {
  const path = producerPath(profile);
  if (profile.status !== "approved" || !path || !profile.name) return null;
  return { name: profile.name, url: `${SITE_URL}${path}?src=wa` };
}

/** @typedef {(key: string, values?: Record<string, string | number>) => string} T */

/**
 * @param {{
 *   product: import("@/components/dashboard/ProductDiscountField").DiscountProduct & { name: string },
 *   page: { name: string, url: string },
 *   locale: string,
 *   t: T,
 *   tPrice: T,
 *   tUnit: T,
 * }} args  t: settings.products.discount.share; tPrice: product_variants; tUnit: price_unit
 * @returns {string | null} null when no discount applies now
 */
export function discountText({ product, page, locale, t, tPrice, tUnit }) {
  const what = offer({ product, locale, t, tPrice, tUnit });
  return what && [what, t("link", { business: isolate(page.name), url: page.url })].join("\n");
}

/** @param {Omit<Parameters<typeof discountText>[0], "page">} args */
function offer({ product, locale, t, tPrice, tUnit }) {
  const name = isolate(product.name);
  const { sale, multi_buy: set, qty_discounts: steps } = product;
  if (sale) {
    const date = formatDate(parseNaiveUtc(sale.ends_at), locale, "dayMonthShort");
    if (sale.percent) return t("sale_percent", { product: name, percent: sale.percent, date });
    const unit = product.price_unit && product.price_unit !== "unit" ? ` ${tUnit(product.price_unit)}` : "";
    return t("sale", { product: name, price: `${formatAgorot(sale.price_agorot)}${unit}`, regular: formatAgorot(sale.regular_agorot) ?? "", date });
  }
  if (set) return t("set", { product: name, qty: set.qty, price: formatAgorot(set.price_agorot) ?? "" });
  if (!steps?.length) return null;
  return `${name}: ${steps.map((s) => tPrice("qty_discount", { percent: s.percent, qty: s.min_qty })).join(", ")}`;
}

/**
 * The page, when customers can buy the product now, so a message about its
 * discount is worth sending: not hidden by the admin, in stock, and with a size
 * in stock when it has sizes (the server's rule, services/product_variants.py
 * `has_stock`). Otherwise null.
 * @template P
 * @param {any} product
 * @param {P} page  what `discountSharePage` returned
 * @returns {P | null}
 */
export function sharePageFor(product, page) {
  if (product.hidden_by_admin_at || product.in_stock === false) return null;
  const sizes = product.variants ?? [];
  return sizes.length === 0 || sizes.some((/** @type {any} */ v) => v.in_stock) ? page : null;
}
