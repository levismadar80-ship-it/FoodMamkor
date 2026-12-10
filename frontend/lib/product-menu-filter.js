// @ts-check
/**
 * Module:   product-menu-filter
 * Purpose:  The business page's two product finders beyond the owner's groups
 *           (MEH-4572, for restaurants and long menus): «הכי מוזמנים», the
 *           products customers order most (the page payload's
 *           popular_product_ids), and a search over name and description.
 * Does NOT: count orders (backend services/popular_products.py) or render.
 * Related:  components/public/ProductGroupChips.jsx (POPULAR chip) ·
 *           components/public/ProductSearch.jsx ·
 *           app/[locale]/producer/[id]/components/ProducerSections.jsx
 * History:  MEH-4572 (creation)
 */

import { nameMatches } from "@/lib/name-matches";

/** The search box shows from this many products in the list. */
export const SEARCH_FROM = 12;
/** One popular product is no choice; the chip needs two. */
export const POPULAR_MIN = 2;

/**
 * The grid's popular products, most ordered first. Ids the grid does not hold
 * (a product hidden or deleted since) are dropped.
 * @template {{ id: string | number }} P
 * @param {P[]} grid
 * @param {string[] | null | undefined} ids
 * @returns {P[]}
 */
export function popularProducts(grid, ids) {
  const byId = new Map(grid.map((item) => [String(item.id), item]));
  return (ids ?? []).flatMap((id) => {
    const product = byId.get(String(id));
    return product ? [product] : [];
  });
}

/**
 * @param {{ name?: string | null, description?: string | null }} product
 * @param {string} query
 */
export function productMatches(product, query) {
  if (query.trim() === "") return true;
  return nameMatches(product.name, query) || (!!product.description && nameMatches(product.description, query));
}

/**
 * The rows the grid shows for the chip that is on and the search.
 * `active`: null = «הכל»; `popularId` / `ungroupedId` are the chip sentinels.
 * @template {{ id: string | number, group_id?: string | null, name?: string | null, description?: string | null }} P
 * @param {P[]} grid
 * @param {{
 *   active: string | null,
 *   popular: P[],
 *   groupIds: Set<string>,
 *   query: string,
 *   popularId: string,
 *   ungroupedId: string,
 * }} opts
 * @returns {P[]}
 */
export function visibleProducts(grid, { active, popular, groupIds, query, popularId, ungroupedId }) {
  /** @type {P[]} */
  let rows = grid;
  if (active === popularId) rows = popular;
  else if (active === ungroupedId) rows = grid.filter((item) => item.group_id == null || !groupIds.has(item.group_id));
  else if (active != null) rows = grid.filter((item) => item.group_id === active);
  return rows.filter((item) => productMatches(item, query));
}
