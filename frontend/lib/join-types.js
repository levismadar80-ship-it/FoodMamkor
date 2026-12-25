// @ts-check
/**
 * Module:   join-types
 * Purpose:  The seven /join/for/<type> pages (Sapir 21/12/2026: «six food
 *           types»; food workshops added 24/12): each page's slug, the site
 *           categories whose businesses it shows, and the message keys of its three points and two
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

/** @typedef {{ src: string, width: number, height: number }} Screen */

/**
 * MEH-4619: the page for food workshop hosts. `query` lists businesses by what
 * they offer (a live workshop), as no site category means «workshop». `page`:
 * the host has no shop, so the shared «חנות» lines have a «עמוד» version of
 * their own (ADR-049), and a third question answers the cost. Two screens with
 * a sample workshop: the customer's page (hero) and the host's list (screen).
 */
const WORKSHOPS = Object.freeze({
  slug: "workshops",
  key: "workshops",
  categories: [],
  query: "experience=true",
  page: true,
  hero: { src: "/join/for/workshops-signup.webp", width: 800, height: 1305 },
  screen: { src: "/join/for/workshops-guest-list.webp", width: 713, height: 593 },
  ownerScreen: true,
});

/**
 * slug: the URL part. key: the messages block. categories: site category
 * slugs (lib/category-taxonomy.js) whose businesses the page lists. screen: a
 * real screen of a demo business that shows one of the type's three points
 * (its text is screen_alt in its own block). hero: what stands beside the
 * title when that screen opens with no food on it («shop», the demo shop's
 * front, or a screen of its own); without it the screen itself does. ownerScreen: the
 * screen is the owner's, and says so (screen_note).
 * @type {ReadonlyArray<{ slug: string, key: string, categories: readonly string[], screen: Screen, hero?: "shop" | Screen, ownerScreen?: boolean, query?: string, page?: boolean }>}
 */
export const JOIN_TYPES = Object.freeze([
  { slug: "cakes", key: "cakes", categories: ["cakes-desserts"], screen: { src: "/join/for/cakes-by-size.webp", width: 800, height: 1520 } },
  { slug: "bakery", key: "bakery", categories: ["bread"], screen: { src: "/join/for/bakery-order-hour.webp", width: 720, height: 1523 }, hero: "shop" },
  { slug: "farm", key: "farm", categories: ["veg", "fruit", "herbs"], screen: { src: "/join/for/farm-delivery.webp", width: 716, height: 1344 } },
  { slug: "dairy-eggs", key: "dairy_eggs", categories: ["dairy", "eggs"], screen: { src: "/join/for/dairy-front.webp", width: 800, height: 1677 } },
  { slug: "pantry", key: "pantry", categories: ["honey", "oil", "spices", "ferments", "chocolate", "drinks", "coffee"], screen: { src: "/join/for/pantry-by-size.webp", width: 800, height: 1280 } },
  { slug: "cooked-to-order", key: "cooked", categories: ["cooked-to-order", "prepared"], screen: { src: "/join/for/cooked-prep-day.webp", width: 720, height: 755 }, ownerScreen: true },
  WORKSHOPS,
]);

/** The three points and two questions every type page shows, in order. */
export const JOIN_TYPE_POINTS = Object.freeze(["p1", "p2", "p3"]);
export const JOIN_TYPE_FAQ = Object.freeze(["q1", "q2"]);
/** A type's questions: a `page` type adds the cost. @param {{ page?: boolean }} type */
export const joinTypeFaq = (type) => (type.page ? [...JOIN_TYPE_FAQ, "q3"] : JOIN_TYPE_FAQ);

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
 * @param {{ categories: readonly string[], query?: string }} type
 * @param {Array<{ id?: number | string | null, slug?: string | null }>} siteCategories
 */
export function joinTypeQuery(type, siteCategories) {
  if (type.query) return type.query;
  const ids = type.categories
    .map((slug) => siteCategories.find((c) => c?.slug === slug)?.id)
    .filter((id) => id != null);
  if (ids.length === 0) return null;
  return ids.map((id) => `category=${encodeURIComponent(String(id))}`).join("&");
}
