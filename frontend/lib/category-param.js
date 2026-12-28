// @ts-check
/**
 * Module:   category-param
 * Purpose:  Make ?category= on /producers name only real categories, before
 *           the page renders.
 * Why (review 15/12): /producers?category=bakery (a slug, not an id) sent
 *           an unknown id to the API, which found 0 businesses, while the
 *           chips showed «כל הקטגוריות» as selected: the page said two
 *           different things. Google calls a page like that a soft 404.
 *           Now a known slug becomes its id and an unknown value is dropped,
 *           so the URL, the chips and the list agree.
 * Does NOT: fetch categories (the page passes the list it already has).
 */

/**
 * @param {string[]} values the ?category= values as given
 * @param {Array<{ id: string|number, slug?: string|null }> | null} categories
 * @returns {{ ids: string[], changed: boolean }}
 */
export function resolveCategoryParams(values, categories) {
  if (!Array.isArray(categories) || categories.length === 0) return { ids: values, changed: false };
  const byId = new Set(categories.map((c) => String(c.id)));
  const bySlug = new Map(categories.filter((c) => c.slug).map((c) => [String(c.slug), String(c.id)]));
  const ids = [];
  for (const v of values) {
    const id = byId.has(v) ? v : bySlug.get(v);
    if (id && !ids.includes(id)) ids.push(id);
  }
  const changed = ids.length !== values.length || ids.some((id, i) => id !== values[i]);
  return { ids, changed };
}
