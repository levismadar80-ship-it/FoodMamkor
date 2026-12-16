// @ts-check
/**
 * Module:   order-link
 * Purpose:  A link that opens a business page with the cart already filled:
 *           `/<slug>?cart=<key>:<qty>,<key>:<qty>`. An AI assistant that
 *           priced an order with the MCP tools hands it to the buyer, who
 *           picks the time and sends it on the site as usual (Shopify's cart
 *           permalinks `/cart/<variant>:<qty>`, the same shape).
 * Touches:  window.location (reads the `cart` query, then removes it from the
 *           address bar so a reload or a shared URL does not add it again).
 * Does NOT: price, validate against the menu or send anything. The lines go
 *           through lib/order-again.js `applyOrderAgain`, which keeps only
 *           what is orderable now, and the order route re-checks everything.
 * Related:  lib/use-order-cart.js (the one caller),
 *           the MCP order tools (MEH-2109 step 1) hand this link out
 * History:  04/12/2026, refs MEH-2109 (ordering through AI assistants,
 *           the hand-off link of the design review)
 */

import { MAX_LINES, MAX_QTY_PER_ITEM } from "@/lib/order-cart";
import { lineKey } from "@/lib/product-variants";

export const CART_PARAM = "cart";

const UUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const LINE_RE = new RegExp(`^(${UUID})(?:~(${UUID}))?:([0-9]{1,3})$`);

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
    const qty = Math.min(MAX_QTY_PER_ITEM, Number(match[3]));
    if (qty < 1) continue;
    const key = lineKey(match[1].toLowerCase(), match[2] ? match[2].toLowerCase() : null);
    lines.set(key, Math.max(lines.get(key) ?? 0, qty));
    if (lines.size >= MAX_LINES) break;
  }
  return lines.size > 0 ? [...lines].map(([key, qty]) => ({ key, qty })) : null;
}

/**
 * Read the `cart` query of the page once and remove it from the address bar
 * (same path, query only: a replace, not a route change).
 * @returns {{ key: string, qty: number }[] | null}
 */
export function takeCartLink() {
  if (typeof window === "undefined") return null;
  const url = new URL(window.location.href);
  const raw = url.searchParams.get(CART_PARAM);
  if (raw === null) return null;
  url.searchParams.delete(CART_PARAM);
  try {
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch {
    // The cart still fills; only the address bar keeps the query.
  }
  return parseCartParam(raw);
}
