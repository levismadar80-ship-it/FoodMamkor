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
// the photos above, and a tap opens the scoped business list. Each group borrows
// the photo of its lead category; `pantry` (oil, honey, spices…) shows the oil
// still. A category no group claims keeps its own photo, or its glyph.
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
 * The home category tiles: one per group the chip row offers, in its order.
 * @param {Array<{key: string, ids?: Array<string|number>, dbCategory?: {slug?: string}, glyphSlug?: string, iconSlug?: string}>} row
 *   categoryGroupRow's output (via useCategoryChips().row).
 * @param {Array<{key: string, label: string}>} chips  useCategoryChips().chips (for the names).
 * @returns {Array<{key: string, label: string, image: string|null, glyphSource: any, href: string, categoryIds: string[]}>}
 *   href — the category page (ADR-046 row 5, Sapir 12/12: a tile opens it, as
 *   it did up to v1.5.46): /producers with the group's category ids, the
 *   query /producers' own chips read (ProducersClient.jsx getAll("category")).
 */
export function categoryTiles(row, chips) {
  const labels = new Map(chips.map((c) => [c.key, c.label]));
  return row.map((g) => {
    const slug = g.dbCategory?.slug;
    const image = Object.hasOwn(GROUP_PHOTO, g.key)
      ? GROUP_PHOTO[/** @type {keyof typeof GROUP_PHOTO} */ (g.key)]
      : (slug && PHOTO_BY_SLUG[slug]) || null;
    const categoryIds = (g.ids ?? []).map(String);
    return {
      key: g.key,
      categoryIds,
      label: labels.get(g.key) ?? g.key,
      image,
      glyphSource: g.dbCategory ?? g.glyphSlug ?? g.iconSlug ?? "",
      href: `/producers?${categoryIds.map((id) => `category=${encodeURIComponent(id)}`).join("&")}`,
    };
  });
}

// Sapir 13/12 (Fiverr / Airbnb show suggestions before the first letter): the
// categories the search offers when it is focused and still empty. Fixed
// order, Sapir's tile order above (MEH-2441), never search logs: MEH-3257
// removed «popular searches» because one IP could steer them.
export const POPULAR_SEARCH_COUNT = 5;

/**
 * The first POPULAR_SEARCH_COUNT categories of CATEGORY_CARDS that exist in
 * the DB list, as the DB rows themselves.
 * @template {{ slug?: string | null }} C
 * @param {C[] | null | undefined} categories
 * @returns {C[]}
 */
export function popularSearchCategories(categories) {
  if (!Array.isArray(categories) || categories.length === 0) return [];
  const bySlug = new Map(categories.filter((c) => c?.slug).map((c) => [c.slug, c]));
  /** @type {C[]} */
  const out = [];
  for (const card of CATEGORY_CARDS) {
    const c = bySlug.get(card.slug);
    if (c) out.push(c);
    if (out.length === POPULAR_SEARCH_COUNT) break;
  }
  return out;
}
