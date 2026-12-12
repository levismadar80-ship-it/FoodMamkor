// @ts-check
// Category card data for the homepage category grid.
// Pure module (no React imports) so it can be consumed by both the
// HomeCategoryGrid component (frontend/app/[locale]/home/HomeCategoryGrid.jsx)
// and the page-level state hook (frontend/lib/use-home-page.js)
// without creating an app/ → lib/ import direction.

// MEH-1080 [T-A]: 1:1 card↔DB-category set (Sapir-locked 10/07/26). Each
// card names exactly one DB category (by `slug` since MEH-4467) and links to
// its category page (MEH-3080: /producers/<slug> where it exists, else
// /producers?category=<id>). Since MEH-3080 (11/12) these ten are the ONE
// category list of the home page: the department chip row that sat under them
// in the producers grid is gone from home. The previous 6 merged-label cards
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
import { REGION_PAGE_MIN, RESERVED_CATEGORY_SLUGS, categoryPagePath } from "@/lib/region-pages";

const unsplash = (id) =>
  `https://images.unsplash.com/${id}?q=80&w=1200&auto=format&fit=crop`;

// MEH-2441 (Sapir 27/10): ירקות = the growers, the core of "from the
// source"; לחמים ואפייה = the largest share of the Wave 1 leads (about a
// third). They lead.
// MEH-3080 (improvement 9, 11/12): the non-food cards (`care` soaps and
// `cosmetics`, the taxonomy's "care" group) close the rail, so the first
// tiles a reader sees say "food". HomeCategoryGridLinks.test.jsx pins it
// against lib/category-taxonomy.js, so a new non-food card cannot land in the
// middle.
// MEH-3076: `slug` = the DB category's slug (backend category_slug.py
// NAME_TO_SLUG), so the tile's shown name comes from messages
// `category_names.<slug>` (lib/category-label.js) on every locale.
export const CATEGORY_CARDS = [
  { key: "veg",   slug: "veg", image: unsplash("photo-1575218823251-f9d243b6f720") },
  { key: "bread", slug: "bread", image: unsplash("photo-1509440159596-0249088772ff") },
  { key: "meat",  slug: "meat", image: unsplash("photo-1613454320437-0c228c8b1723") },
  { key: "dairy", slug: "dairy", image: unsplash("photo-1667645895855-2d3f7000a7be") },
  { key: "oil",   slug: "oil", image: unsplash("photo-1474979266404-7eaacbcd87c5") },
  { key: "fish",  slug: "fish", image: unsplash("photo-1500732917506-30dc38b6477f") },
  { key: "fruit", slug: "fruit", image: unsplash("photo-1610832958506-aa56368176cf") },
  { key: "drinks", slug: "drinks", image: unsplash("photo-1556442281-77c90134c61f") },
  { key: "care",  slug: "care", image: unsplash("photo-1614806687007-2215a9db3b1c") },
  // MEH-1098 (A1): the DB category was renamed to natural cosmetics; the
  // card resolves by slug, so a rename no longer moves it (MEH-4467).
  { key: "cream", slug: "cosmetics", image: unsplash("photo-1612817288484-6f916006741a") },
];

// Exact-slug resolution — category ids differ per environment
// (autoincrement), so they resolve at runtime against GET /categories.
// A card whose category is absent gets categoryId:null and renders
// inert (no dead link).
// MEH-1080: exact match replaced includes()-first-match (DISC-03).
// MEH-4467: by `slug` (NOT NULL in the DB), not the Hebrew display name.
// MEH-3080 (improvement 7, 11/12): each resolved card also carries its
// `href`. The clean category page /producers/<slug> (MEH-4406) when it exists
// — `pageSlugs`, from categoryPageSlugs below — and /producers?category=<id>
// otherwise: that page 404s under REGION_PAGE_MIN businesses, and a tile must
// never be a dead link. No `pageSlugs` (the server could not read the
// catalog) → every card takes the query form, which always answers.
/**
 * @param {Array<{ slug: string }>} cards
 * @param {Array<{ id: number | string, slug?: string | null }>} categories
 * @param {ReadonlyArray<string> | null} [pageSlugs]
 */
export function matchCategoryId(cards, categories, pageSlugs = null) {
  const pages = new Set(pageSlugs ?? []);
  return cards.map((card) => {
    const found = categories.find((c) => c.slug === card.slug);
    if (!found) return { ...card, categoryId: null, href: null };
    const href = pages.has(card.slug)
      ? categoryPagePath(card.slug)
      : `/producers?category=${found.id}`;
    return { ...card, categoryId: found.id, href };
  });
}

/**
 * MEH-3080 (improvement 7): the category slugs whose national page
 * (/producers/<slug>) exists, counted over the home page's own unfiltered
 * GET /producers. The page's gate (app/[locale]/producers/[category]/page.js)
 * is GET /producers?category=<id> with at least REGION_PAGE_MIN rows, the
 * same base list sitemap.js counts. A count from a list that turned out to be
 * cut short is a lower bound, so a slug it lets through still has its page.
 *
 * @param {Array<{ categories?: Array<{ id?: number | string | null }> }> | null} producers
 * @param {Array<{ id: number | string, slug?: string | null }> | null} categories
 * @returns {string[] | null} null when either list is missing.
 */
export function categoryPageSlugs(producers, categories) {
  if (!Array.isArray(producers) || !Array.isArray(categories)) return null;
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const p of producers) {
    const ids = new Set((p?.categories ?? []).map((c) => c?.id).filter((id) => id != null).map(String));
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return categories
    .filter((c) => c.slug && !RESERVED_CATEGORY_SLUGS.includes(c.slug))
    .filter((c) => (counts.get(String(c.id)) ?? 0) >= REGION_PAGE_MIN)
    .map((c) => /** @type {string} */ (c.slug));
}
