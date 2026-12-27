// @ts-check
/**
 * Module:   name-matches
 * Purpose:  The one text match for a short product search: the text holds the
 *           search; case, the spaces around the search and the way a geresh,
 *           a gershayim or a maqaf is typed are ignored. An empty
 *           search matches everything.
 * Related:  components/dashboard/orders/use-products-selection.js (the owner's
 *           products list) · lib/product-menu-filter.js (the business page)
 * History:  MEH-4344 (in use-products-selection.js); moved here for its second
 *           user, MEH-4572 (rule of two).
 */

// MEH-4467: one sign, several characters: a phone types ’ and ״ where a
// computer types ' and ". The same list as hebrew_search.py `_SAME_SIGN`.
const oneSign = (/** @type {string} */ text) =>
  text.toLocaleLowerCase().replace(/[׳’‘]/g, "'").replace(/[״”“]/g, '"').replace(/[־–]/g, "-");

/**
 * @param {string | null | undefined} name
 * @param {string} query
 */
export function nameMatches(name, query) {
  const needle = oneSign(query.trim());
  return needle === "" || oneSign(String(name ?? "")).includes(needle);
}
