// @ts-check
// Category photos for the homepage category row.
// Pure module (no React imports) so it can be consumed by both the
// HomeCategoryGrid component (frontend/app/[locale]/home/HomeCategoryGrid.jsx)
// and the page-level state hook (frontend/lib/use-home-page.js)
// without creating an app/ → lib/ import direction.

// MEH-1080 [T-A]: 1:1 card↔DB-category set (Sapir-locked 10/07/26). Each
// card names exactly one DB category (by `slug` since MEH-4467) and links to
// /producers?category=<id>. The previous 6 merged-label cards
// ("בשר, עוף ודגים" etc.) with fuzzy `match` arrays are gone — the
// includes()-first-match mapping silently hid producers whose category
// appeared later in a card's label (MEH-1077 DISC-03).
// Ordering: hero cards lead (first 2); the rest follow. Cards render photos
// (MEH-1183); the geometric glyph is the no-photo fallback only.
// MEH-683: the glyph fallback is keyed by `slug` (MEH-4467), not `key` — `key`
// remains the stable React key.
//
// MEH-1183: `image` is a TEMPORARY bridge asset — Unsplash free-license
// stock (MEH-1182 wired the `images.unsplash.com` remotePattern + CSP
// img-src allowlist in next.config.js). These are placeholders to be
// replaced by real business photos after MEH-1184; deliberately NOT
// Cloudinary (bridge assets, not user uploads). A card without an `image`
// falls back to its hand-drawn glyph / Phosphor Leaf, unchanged.
// Base params: q=80 (quality) · w=1200 (max render width) · auto=format
// (WebP/AVIF negotiation) · fit=crop.
// July 2026 (Sapir picks): drinks / fruit / bread bridge photo IDs
// swapped for 3 new Unsplash stills. Still TEMPORARY bridge assets —
// same replace-after-MEH-1184 plan applies (real business photos).
import { categoryHref } from "@/lib/region-pages";

const unsplash = (id) =>
  `https://images.unsplash.com/${id}?q=80&w=1200&auto=format&fit=crop`;

// MEH-2441 (Sapir 27/10): the first two are the large tiles. ירקות = the
// growers, the core of "from the source"; לחמים ואפייה = the largest share of
// the Wave 1 leads (about a third). Then the rest in the previous order.
// MEH-3076: `slug` = the DB category's slug (backend category_slug.py
// NAME_TO_SLUG), so the tile's shown name comes from messages
// `category_names.<slug>` (lib/category-label.js) on every locale.
export const CATEGORY_CARDS = [
  { key: "veg",   slug: "veg", image: unsplash("photo-1575218823251-f9d243b6f720") },
  { key: "bread", slug: "bread", image: unsplash("photo-1509440159596-0249088772ff") },
  { key: "meat",  slug: "meat", image: unsplash("photo-1613454320437-0c228c8b1723") },
  { key: "dairy", slug: "dairy", image: unsplash("photo-1667645895855-2d3f7000a7be") },
  { key: "oil",   slug: "oil", image: unsplash("photo-1474979266404-7eaacbcd87c5") },
  { key: "care",  slug: "care", image: unsplash("photo-1614806687007-2215a9db3b1c") },
  { key: "fish",  slug: "fish", image: unsplash("photo-1500732917506-30dc38b6477f") },
  { key: "fruit", slug: "fruit", image: unsplash("photo-1610832958506-aa56368176cf") },
  { key: "drinks", slug: "drinks", image: unsplash("photo-1556442281-77c90134c61f") },
  // MEH-1098 (A1): the DB category was renamed to natural cosmetics; the
  // card resolves by slug, so a rename no longer moves it (MEH-4467).
  { key: "cream", slug: "cosmetics", image: unsplash("photo-1612817288484-6f916006741a") },
];

// MEH-3080 follow-up (Sapir 11/12, «כמו wolt»): the home page has ONE category
// row. Its tiles are the department groups of the chip row
// (lib/use-category-chips.js → lib/map-chips.js categoryGroupRow), drawn with
// the photos above. Since Sapir 12/12 a tap opens the category's page again
// (categoryTileHref); the sticky chips below still filter the grid in place.
// Each group borrows the photo of its lead category; `pantry` (oil, honey,
// spices…) shows the oil still. A category no group claims keeps its own
// photo, or its glyph.
const PHOTO_BY_SLUG = Object.fromEntries(CATEGORY_CARDS.map((c) => [c.slug, c.image]));
export const GROUP_PHOTO = Object.freeze({
  meat: PHOTO_BY_SLUG.meat,
  produce: PHOTO_BY_SLUG.veg,
  dairy: PHOTO_BY_SLUG.dairy,
  bread: PHOTO_BY_SLUG.bread,
  pantry: PHOTO_BY_SLUG.oil,
  care: PHOTO_BY_SLUG.care,
});

/**
 * MEH-3080 (Sapir 12/12, «לא אישרתי להוריד»): how many businesses each
 * category has, counted over the home page's own unfiltered GET /producers
 * (the server reads it already; page.js hands the counts down with the chip
 * gate). A business in two categories counts toward both, once each — the
 * category page's own `?category=` filter is `categories.any(...)`.
 * Ported from #6405's categoryPageSlugs. A list cut short by paging gives a
 * LOWER bound, so a category it lets past REGION_PAGE_MIN does have its page.
 *
 * @param {unknown} producers
 * @returns {Record<string, number> | null} null when there is no list.
 */
export function categoryCounts(producers) {
  if (!Array.isArray(producers)) return null;
  /** @type {Record<string, number>} */
  const counts = {};
  for (const row of producers) {
    const ids = new Set(
      (row?.categories ?? [])
        .map((/** @type {any} */ cat) => cat?.id)
        .filter((/** @type {any} */ id) => id != null)
        .map(String),
    );
    for (const id of ids) counts[id] = (counts[id] ?? 0) + 1;
  }
  return counts;
}

/**
 * MEH-3080 (Sapir 12/12): a tile OPENS its category page again; it does not
 * filter the home grid in place. The link of one group tile:
 *
 *  - The group has one category with businesses → that category's link,
 *    lib/region-pages.js categoryHref: the clean /producers/<slug> page when
 *    its count reaches REGION_PAGE_MIN, else /producers?category=<id>, which
 *    always answers 200. A tile never links to a 404.
 *  - Several → /producers with each of the group's ids, the department chip
 *    /producers lights for them (its row is built by the same
 *    useCategoryChips). There is no page per department.
 *
 * "Has businesses" is read from `counts` only when they cover the whole
 * catalog (`complete`); otherwise every id of the group is kept, since a
 * category missing from a partial list may sit past it.
 *
 * @param {{ ids?: string[] }} group  one categoryGroupRow entry.
 * @param {TileLinks} [links]
 * @returns {string | null} null for a group with no ids (never in practice).
 */
export function categoryTileHref(group, links = {}) {
  const ids = (group?.ids ?? []).map(String);
  if (ids.length === 0) return null;
  const counts = links.tally?.counts ?? null;
  const target = liveIds(ids, links.tally);
  if (target.length > 1) {
    const query = target.map((id) => "category=" + encodeURIComponent(id)).join("&");
    return `/producers?${query}`;
  }
  const [id] = target;
  const category = (links.categories ?? []).find((cat) => String(cat.id) === id) ?? { id };
  return categoryHref(category, counts ? counts[id] : null);
}

/**
 * The ids of a group that have businesses, when the counts cover the whole
 * catalog; every id otherwise (and when none is counted, so a tile still links).
 * @param {string[]} ids
 * @param {TileLinks["tally"]} tally
 */
function liveIds(ids, tally) {
  const counts = tally?.complete ? tally.counts : null;
  if (!counts) return ids;
  const live = ids.filter((id) => (counts[id] ?? 0) > 0);
  return live.length > 0 ? live : ids;
}

/**
 * @typedef {{
 *   categories?: Array<{ id: number | string, slug?: string | null }>,
 *   tally?: { counts?: Record<string, number> | null, complete?: boolean } | null,
 * }} TileLinks  MEH-3080: the DB categories and the server's counts per id.
 */

/**
 * The home category tiles: one per group the chip row offers, in its order.
 * @param {Array<{key: string, ids?: string[], dbCategory?: {slug?: string}, glyphSlug?: string, iconSlug?: string}>} row
 *   categoryGroupRow's output (via useCategoryChips().row).
 * @param {Array<{key: string, label: string}>} chips  useCategoryChips().chips (for the names).
 * @param {TileLinks} [links]  MEH-3080: for each tile's `href`.
 * @returns {Array<{key: string, label: string, image: string|null, glyphSource: any, ids: string[], href: string|null}>}
 */
export function categoryTiles(row, chips, links = {}) {
  const labels = new Map(chips.map((c) => [c.key, c.label]));
  return row.map((g) => {
    const slug = g.dbCategory?.slug;
    const image = Object.hasOwn(GROUP_PHOTO, g.key)
      ? GROUP_PHOTO[/** @type {keyof typeof GROUP_PHOTO} */ (g.key)]
      : (slug && PHOTO_BY_SLUG[slug]) || null;
    return {
      key: g.key,
      label: labels.get(g.key) ?? g.key,
      image,
      glyphSource: g.dbCategory ?? g.glyphSlug ?? g.iconSlug ?? "",
      ids: (g.ids ?? []).map(String),
      href: categoryTileHref(g, links),
    };
  });
}
