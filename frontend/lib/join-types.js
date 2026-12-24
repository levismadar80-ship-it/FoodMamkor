// @ts-check
/**
 * Module:   join-types
 * Purpose:  The six /join/for/<type> pages (Sapir 21/12/2026: «six food
 *           types»): each page's slug, the site categories whose businesses
 *           it shows, and the message keys of its three points and two
 *           questions. Owners search «אתר הזמנות לעוגות», not «מהמקור»;
 *           one page per food type answers that search.
 * Does NOT: hold copy (messages `join_types`, one block per key), or decide which
 *           businesses are listed (the public GET /producers does).
 * Related:  app/[locale]/join/for/[type]/page.js · lib/category-taxonomy.js
 *           (the category slugs) · components/join/RecentBusinesses.jsx
 *           (BusinessStrip, the logo row).
 * History:  MEH-4619 (creation, 21/12/2026).
 */

const JOIN_TYPES_BASE = "/join/for";

/**
 * slug: the URL part. key: the messages block. categories: site category
 * slugs (lib/category-taxonomy.js) whose businesses the page lists. screen: a
 * real screen of a demo business that shows one of the type's three points
 * (its text is screen_alt in its own block). leads: the shops shown first
 * beside the title, chosen for their photo; one that is no longer listed is
 * skipped and the newest business takes its place.
 * @type {ReadonlyArray<{ slug: string, key: string, categories: readonly string[], leads: readonly string[], screen: { src: string, width: number, height: number } }>}
 */
export const JOIN_TYPES = Object.freeze([
  { slug: "cakes", key: "cakes", categories: ["cakes-desserts"], leads: ["tbonibos", "yamit-desserts", "ortalis-sweet-boutique"], screen: { src: "/join/for/cakes-sizes.webp", width: 780, height: 1588 } },
  { slug: "bakery", key: "bakery", categories: ["bread"], leads: ["fischgrund-bakery", "pitputim", "tasty-v"], screen: { src: "/join/for/bakery-order.webp", width: 716, height: 1654 } },
  { slug: "farm", key: "farm", categories: ["veg", "fruit", "herbs"], leads: ["farmerim", "meshekforer", "haziza-agriculture"], screen: { src: "/join/for/farm-delivery-check.webp", width: 712, height: 1174 } },
  { slug: "dairy-eggs", key: "dairy_eggs", categories: ["dairy", "eggs"], leads: ["magbena", "ilanhalulan", "pri-teva"], screen: { src: "/join/for/dairy-shop.webp", width: 780, height: 2036 } },
  { slug: "pantry", key: "pantry", categories: ["honey", "oil", "spices", "ferments", "chocolate", "drinks", "coffee"], leads: ["dvash-harama", "meshek-dvir-kfar-netter", "meshek-pinchas"], screen: { src: "/join/for/pantry-sizes.webp", width: 780, height: 1396 } },
  { slug: "cooked-to-order", key: "cooked", categories: ["cooked-to-order", "prepared"], leads: ["aruhot-ktanot", "avigail-lisha-ofakim", "bustan-habsor"], screen: { src: "/join/for/cooked-prep.webp", width: 716, height: 660 } },
]);

/** The three points and two questions every type page shows, in order. */
export const JOIN_TYPE_POINTS = Object.freeze(["p1", "p2", "p3"]);
export const JOIN_TYPE_FAQ = Object.freeze(["q1", "q2"]);

/** @param {string} slug */
export function joinTypeBySlug(slug) {
  return JOIN_TYPES.find((t) => t.slug === slug) ?? null;
}

/** @param {string} slug */
export function joinTypePath(slug) {
  return `${JOIN_TYPES_BASE}/${slug}`;
}

/**
 * The /producers query for a type's businesses: one repeated `category`
 * per site category the API knows (GET /producers takes a list).
 * Unknown slugs are dropped; null when none is known.
 * @param {{ categories: readonly string[] }} type
 * @param {Array<{ id?: number | string | null, slug?: string | null }>} siteCategories
 */
export function joinTypeQuery(type, siteCategories) {
  const ids = type.categories
    .map((slug) => siteCategories.find((c) => c?.slug === slug)?.id)
    .filter((id) => id != null);
  if (ids.length === 0) return null;
  return ids.map((id) => `category=${encodeURIComponent(String(id))}`).join("&");
}
