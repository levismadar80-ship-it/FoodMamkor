// @ts-check
/**
 * Module:   categories-page
 * Purpose:  The groups of the «כל הקטגוריות» page (/categories, MEH-4615):
 *           every category with at least one approved business, ordered by the
 *           six department groups of the /map and /producers chip row, each
 *           with its business count and its link. The page draws the groups as
 *           one grid with no headings (Sapir 23/12/2026); they set the order.
 * Touches:  nothing — pure data in, data out (no React, no fetch).
 * Does NOT: own the groups or their order (lib/map-chips.js CATEGORY_CHIPS,
 *           built from lib/category-taxonomy.js), the threshold of a category
 *           page or its link (lib/region-pages.js categoryHref), the counts
 *           (lib/landing-listing.js categoryTotals) or any name.
 * Related:  app/[locale]/categories/page.js (the one caller) ·
 *           __tests__/CategoriesPageGroups.test.js.
 * History:  MEH-4615 (creation, Sapir 11/12: «הקטגוריות בקבוצות עם כותרות,
 *           בהשראת וולט»).
 */
import { CATEGORY_CHIPS } from "./map-chips";
import { taxonomyEntry } from "./category-taxonomy";
import { categoryHref } from "./region-pages";

/** The page's path (sitemap.js, the entry links). English only. */
export const CATEGORIES_PAGE_PATH = "/categories";

/** The six groups in the chip row's order («כל» is a reset, not a group). */
export const CATEGORY_GROUP_ORDER = Object.freeze(
  CATEGORY_CHIPS.filter((chip) => chip.key !== "all").map((chip) => chip.key),
);

/** A category the taxonomy does not know yet (created from the admin) lands here, last. */
export const UNGROUPED_KEY = "other";

/**
 * @typedef {{ id: number | string, slug?: string | null, name?: string | null }} CategoryRow
 * @typedef {{ category: CategoryRow, total: number, href: string }} CategoryTile
 * @typedef {{ key: string, tiles: CategoryTile[] }} CategoryGroupSection
 */

/**
 * Pure. Categories with 0 businesses are left out, and so is a group left
 * empty. Inside a group the fullest category comes first; a tie keeps the
 * order the API sent (GET /categories is ordered by id), so the page is the
 * same on every render.
 *
 * @param {CategoryRow[] | null | undefined} categories  GET /categories
 * @param {Record<string, number> | null | undefined} totals  id → approved businesses (categoryTotals)
 * @returns {CategoryGroupSection[]}
 */
export function buildCategoryGroups(categories, totals) {
  /** @type {Map<string, Array<CategoryTile & { order: number }>>} */
  const byGroup = new Map();
  for (const [order, category] of (categories ?? []).entries()) {
    if (category?.id == null) continue;
    const total = Number(totals?.[String(category.id)] ?? 0);
    if (!Number.isFinite(total) || total <= 0) continue;
    const group = taxonomyEntry(category)?.group ?? UNGROUPED_KEY;
    const tiles = byGroup.get(group) ?? [];
    tiles.push({ category, total, href: categoryHref(category, total), order });
    byGroup.set(group, tiles);
  }
  return [...CATEGORY_GROUP_ORDER, UNGROUPED_KEY]
    .filter((key) => byGroup.has(key))
    .map((key) => ({
      key,
      tiles: /** @type {Array<CategoryTile & { order: number }>} */ (byGroup.get(key))
        .sort((left, right) => right.total - left.total || left.order - right.order)
        .map(({ category, total, href }) => ({ category, total, href })),
    }));
}
