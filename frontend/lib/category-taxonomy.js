// @ts-check
/**
 * Module:   category-taxonomy
 * Purpose:  The ONE list of product categories the frontend knows: each
 *           category's stable slug and its department
 *           group (the 6 groups of the /map and /producers chip row), read
 *           from the backend's own table through lib/server-constants.json.
 *           Every other category list in the frontend derives from this one.
 * Touches:  nothing — React-free data (map-chips.js and pure-logic tests import
 *           it without a renderer).
 * Does NOT: own glyphs or colours (lib/category-registry.js, keyed by these
 *           slugs), own the shown name (messages `category_names.<slug>`,
 *           lib/category-label.js), or own the taxonomy itself — the DB does.
 *           A new admin category that is missing here still works everywhere:
 *           it gets the fallback glyph and its own chip (map-chips
 *           categoryGroupRow), it just has no group, glyph or English name.
 * Related:  backend/app/services/category_slug.py CATEGORY_GROUPS (the source) ·
 *           scripts/shared_constants.py (writes the JSON) ·
 *           __tests__/CategoryTaxonomyGuard.test.js (every category is
 *           complete in every registry).
 * History:  MEH-3076 (creation, Sapir 21/11: «הכל לתקן ולעשות לפני השקה» —
 *           one record per category, keyed by slug, the Shopify / Etsy / Yelp
 *           taxonomy shape; replaces six hand-kept lists keyed by Hebrew name).
 *           MEH-3531 (generated from the backend; was a hand copy).
 */

import SHARED from "@/lib/server-constants.json";

/** @typedef {"meat" | "produce" | "dairy" | "bread" | "pantry" | "care"} CategoryGroup */

/**
 * Generated: backend/app/services/category_slug.py CATEGORY_GROUPS, in its order.
 * To add a category, add it there and run `python scripts/shared_constants.py`;
 * CategoryTaxonomyGuard then names the glyph and the two names still missing.
 * MEH-4467: no Hebrew name here. `categories.slug` is NOT NULL in the DB, so
 * every row the API sends carries one; the shown name is messages
 * `category_names.<slug>` (lib/category-label.js).
 *
 * @type {ReadonlyArray<{ slug: string, group: CategoryGroup }>}
 */
export const CATEGORY_TAXONOMY = Object.freeze(
  SHARED.category_taxonomy.map(([slug, group]) => ({ slug, group: /** @type {CategoryGroup} */ (group) })),
);

/** @param {CategoryGroup} group @returns {string[]} the slugs in that group. */
export function slugsInGroup(group) {
  return CATEGORY_TAXONOMY.filter((c) => c.group === group).map((c) => c.slug);
}

/**
 * The taxonomy record for a DB category, by its slug (MEH-4467: by slug only;
 * the Hebrew-name fallback is gone, the name is display text that can change).
 *
 * @param {string | { slug?: string | null } | null | undefined} category a slug or a DB row
 */
export function taxonomyEntry(category) {
  const slug = typeof category === "string" ? category : category?.slug;
  return slug ? CATEGORY_TAXONOMY.find((c) => c.slug === slug) : undefined;
}

/**
 * MEH-3076 (Sapir 21/11, «צבע לקבוצה»): the 6 groups in chip-row order. The
 * /map legend and the pin colours both read this order; the chip row
 * (lib/map-chips.js CATEGORY_CHIPS) lists the same keys.
 *
 * @type {ReadonlyArray<CategoryGroup>}
 */
export const CATEGORY_GROUPS = Object.freeze(["meat", "produce", "dairy", "bread", "pantry", "care"]);

/**
 * The group of a DB category, or undefined for one the taxonomy does not know
 * (an admin-created row: no group colour, no legend row).
 *
 * @param {Parameters<typeof taxonomyEntry>[0]} category
 * @returns {CategoryGroup | undefined}
 */
export function groupOf(category) {
  return taxonomyEntry(category)?.group;
}
