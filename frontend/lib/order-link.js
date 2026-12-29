// @ts-check
/**
 * Module:   order-link
 * Purpose:  A link that opens a business page with the cart already filled:
 *           `/<slug>?cart=<key>:<qty>,<key>:<qty>`. An AI assistant that
 *           priced an order with the MCP tools hands it to the buyer, who
 *           picks the time and sends it on the site as usual (Shopify's cart
 *           permalinks `/cart/<variant>:<qty>`, the same shape). And
 *           `/<slug>?order=open`: «להמשך ההזמנה» on /cart, which opens the
 *           order sheet on the cart this browser already holds.
 * Touches:  window.location (reads each query once, then removes it from the
 *           address bar so Back, a reload or a shared URL does not act again).
 * Does NOT: price, validate against the menu or send anything. The lines go
 *           through lib/order-again.js `applyOrderAgain`, which keeps only
 *           what is orderable now, and the order route re-checks everything.
 * Related:  lib/use-order-cart.js (the one caller),
 *           the MCP order tools (MEH-2109 step 1) hand this link out
 * History:  04/12/2026, refs MEH-2109 (ordering through AI assistants,
 *           the hand-off link of the design review); MEH-4821 (`?order=open`)
 */

import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { lineKey } from "@/lib/product-variants";

export const CART_PARAM = "cart";
const ORDER_PARAM = "order";
const ORDER_OPEN = "open";

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
// product, product~variant, or product~[variant]~<option ids joined by «.»>
// (a dish with add-ons, MEH-4467): the cart's own lineKey.
const LINE_RE = new RegExp(`^(${UUID})(?:~(${UUID})?~(${UUID}(?:\\.${UUID})*)|~(${UUID}))?:([0-9]{1,3})$`);

/**
 * The lines of a `cart` value, or null when there are none. A malformed
 * line is dropped, never guessed; quantities are clamped to the order caps.
 * @param {string | null | undefined} value
 * @returns {{ key: string, qty: number }[] | null}
 */
export function parseCartParam(value) {
  if (!value) return null;
  /** @type {Map<string, number>} */
  const lines = new Map();
  for (const part of value.split(",")) {
    const match = LINE_RE.exec(part.trim());
    if (!match) continue;
    const qty = Math.min(MAX_QTY_PER_ITEM, Number(match[5]));
    if (qty < 1) continue;
    const variant = match[2] ?? match[4];
    const options = match[3] ? match[3].toLowerCase().split(".") : [];
    const key = lineKey(match[1].toLowerCase(), variant ? variant.toLowerCase() : null, options);
    lines.set(key, Math.max(lines.get(key) ?? 0, qty));
    if (lines.size >= MAX_LINES) break;
  }
  return lines.size > 0 ? [...lines].map(([key, qty]) => ({ key, qty })) : null;
}

/**
 * Read one query of the page and remove it from the address bar (same path,
 * query only: a replace, not a route change).
 * @param {string} name
 * @returns {string | null}
 */
function takeParam(name) {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const raw = url.searchParams.get(name);
  if (raw === null) return null;
  url.searchParams.delete(name);
  try {
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    // The page still acts on it; only the address bar keeps the query.
  }
  return raw;
}

/**
 * The lines of the page's `cart` query, read once.
 * @returns {{ key: string, qty: number }[] | null}
 */
export function takeCartLink() {
  return parseCartParam(takeParam(CART_PARAM));
}

/**
 * A business page's address that opens its order sheet on the saved cart.
 * @param {string | null} path the business page (lib/producer-path.js)
 * @returns {string | null}
 */
export function openOrderPath(path) {
  return path && `${path}?${ORDER_PARAM}=${ORDER_OPEN}`;
}

/** Whether the page was opened with `?order=open`, read once. */
export function takeOpenOrder() {
  return takeParam(ORDER_PARAM) === ORDER_OPEN;
}
