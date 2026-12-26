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
 * History:  MEH-4572 (creation); MEH-4863 (which products carry «הכי מוזמן»)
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

/** MEH-4863: this many products at most carry «הכי מוזמן». */
export const MOST_ORDERED_MARKS = 3;

/**
 * The products that carry «הכי מוזמן», as string ids: the first of the ranked
 * list, and never more than half of the business's products, since a mark on
 * most of a menu tells nothing apart. Ranked over the whole catalogue, the
 * leading product too, so a second-ranked product is not promoted by it.
 * @param {{ id: string | number }[]} catalogue
 * @param {string[] | null | undefined} ids
 * @returns {Set<string>}
 */
export function mostOrderedIds(catalogue, ids) {
  const max = Math.min(MOST_ORDERED_MARKS, Math.floor(catalogue.length / 2));
  return new Set(popularProducts(catalogue, ids).slice(0, max).map((p) => String(p.id)));
}

/**
 * Does this product carry the mark now? Not while it reads «אזל»: marked out,
 * its daily stock used up (`left`), or every size of it one of the two.
 * @param {Set<string>} marked mostOrderedIds
 * @param {string | number} id
 * @param {{ in_stock: boolean, left?: number | null, variants?: { in_stock: boolean, left?: number | null }[] } | null} [orderable] its row in the order menu
 */
export function isMostOrdered(marked, id, orderable) {
  if (!marked.has(String(id))) return false;
  if (!orderable) return true;
  const sizes = orderable.variants?.length ? orderable.variants : [orderable];
  return orderable.in_stock && orderable.left !== 0 && sizes.some((size) => size.in_stock && size.left !== 0);
}

/**
 * @param {{ name?: string | null, description?: string | null }} product
 * @param {string} query
 */
function productMatches(product, query) {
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
