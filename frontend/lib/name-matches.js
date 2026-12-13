// @ts-check
/**
 * Module:   name-matches
 * Purpose:  The one text match for a short product search: the text holds the
 *           search, case and the spaces around the search ignored. An empty
 *           search matches everything.
 * Related:  components/dashboard/orders/use-products-selection.js (the owner's
 *           products list) · lib/product-menu-filter.js (the business page)
 * History:  MEH-4344 (in use-products-selection.js); moved here for its second
 *           user, MEH-4572 (rule of two).
 */

/**
 * @param {string | null | undefined} name
 * @param {string} query
 */
export function nameMatches(name, query) {
  const needle = query.trim().toLocaleLowerCase();
  return needle === "" || String(name ?? "").toLocaleLowerCase().includes(needle);
}
