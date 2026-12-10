// @ts-check
/**
 * Module:   category-taxonomy
 * Purpose:  The ONE list of product categories the frontend knows: each
 *           category's stable slug and its department
 *           group (the 6 groups of the /map and /producers chip row). Every
 *           other category list in the frontend derives from this one.
 * Touches:  nothing — React-free data (map-chips.js and pure-logic tests import
 *           it without a renderer).
 * Does NOT: own glyphs or colours (lib/category-registry.js, keyed by these
 *           slugs), own the shown name (messages `category_names.<slug>`,
 *           lib/category-label.js), or own the taxonomy itself — the DB does.
 *           A new admin category that is missing here still works everywhere:
 *           it gets the fallback glyph and its own chip (map-chips
 *           categoryGroupRow), it just has no group, glyph or English name.
 * Related:  backend/app/services/category_slug.py NAME_TO_SLUG (the 18 seeded
 *           slugs) · the RENAMES of revision b3d5f7a9c1e2 (the English
 *           slugs of the admin-created rows, MEH-3911) ·
 *           __tests__/CategoryTaxonomyGuard.test.js (holds this list equal to
 *           the backend table and complete in every registry).
 * History:  MEH-3076 (creation, Sapir 21/11: «הכל לתקן ולעשות לפני השקה» —
 *           one record per category, keyed by slug, the Shopify / Etsy / Yelp
 *           taxonomy shape; replaces six hand-kept lists keyed by Hebrew name).
 */

/** @typedef {"meat" | "produce" | "dairy" | "bread" | "pantry" | "care"} CategoryGroup */

/**
 * Order = the order of NAME_TO_SLUG, then categories created from the admin.
 * MEH-4467: no Hebrew name here. `categories.slug` is NOT NULL in the DB, so
 * every row the API sends carries one; the shown name is messages
 * `category_names.<slug>` (lib/category-label.js).
 *
 * @type {ReadonlyArray<{ slug: string, group: CategoryGroup }>}
 */
export const CATEGORY_TAXONOMY = Object.freeze([
  { slug: "meat", group: "meat" },
  { slug: "dairy", group: "dairy" },
  { slug: "eggs", group: "dairy" },
  { slug: "bread", group: "bread" },
  { slug: "oil", group: "pantry" },
  { slug: "veg", group: "produce" },
  { slug: "fruit", group: "produce" },
  { slug: "ferments", group: "pantry" },
  { slug: "prepared", group: "pantry" },
  { slug: "herbs", group: "care" },
  { slug: "care", group: "care" },
  { slug: "cosmetics", group: "care" },
  { slug: "candles", group: "care" },
  { slug: "drinks", group: "pantry" },
  { slug: "spices", group: "pantry" },
  { slug: "chocolate", group: "pantry" },
  { slug: "honey", group: "pantry" },
  { slug: "fish", group: "meat" },
  // MEH-3401 / MEH-3738 / MEH-3911: created from the admin. Their slugs were
  // transliterations until MEH-3911 renamed them to English (revision
  // b3d5f7a9c1e2, which __tests__/CategoryTaxonomyGuard.test.js reads).
  { slug: "coffee", group: "pantry" },
  // MEH-3738: cooked to order (platters, salads, small catering).
  { slug: "cooked-to-order", group: "pantry" },
  // MEH-3911: cakes, cookies, tarts, desserts. Baked goods, so the bread group.
  { slug: "cakes-desserts", group: "bread" },
]);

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
