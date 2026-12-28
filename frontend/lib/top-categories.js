// @ts-check
/**
 * Module:   top-categories
 * Purpose:  The category names with the most businesses right now, for meta
 *           descriptions that name what the site carries (MEH-4459). The list
 *           follows the catalog, so it needs no edit when farms, bakeries or
 *           shops become the majority (Sapir 08/12).
 * Touches:  Railway backend over HTTP (catalogForCache), cached one hour.
 * Does NOT: write any copy of its own. Names come from `category_names` in
 *           messages/{he,en}.json, the same names the category pages use.
 * Related:  app/[locale]/page.js, app/[locale]/producers/page.jsx,
 *           app/[locale]/producers/region/[region]/page.js
 */
import "server-only";
import he from "../messages/he.json";
import en from "../messages/en.json";
import { catalogForCache } from "@/lib/catalog-for-cache";
import SHARED from "@/lib/server-constants.json";

const NAMES = { he: he.category_names ?? {}, en: en.category_names ?? {} };
const TOP_CATEGORY_COUNT = SHARED.top_categories_shown;

/**
 * Pure: the `n` category slugs that most businesses carry, ties broken by
 * slug so the text is the same on every build.
 * @param {Array<{categories?: Array<{slug?: string}>}>} producers
 * @param {number} [n]
 * @returns {string[]}
 */
export function rankCategorySlugs(producers, n = TOP_CATEGORY_COUNT) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const p of producers ?? []) {
    const slugs = new Set((p?.categories ?? []).map((c) => c?.slug).filter(Boolean));
    for (const slug of slugs) counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, n)
    .map(([slug]) => slug);
}

/**
 * Pure: «דבש, שמנים, עוגות וקינוחים, פירות» — the top slugs as their names in
 * the page's language, comma-joined (the template adds «ועוד»). Empty string
 * when none have a name, so the caller can fall back.
 * @param {Array<{categories?: Array<{slug?: string}>}>} producers
 * @param {string} locale
 * @returns {string}
 */
export function topCategoryList(producers, locale) {
  const names = NAMES[locale] ?? NAMES.he;
  return rankCategorySlugs(producers)
    .map((slug) => (Object.hasOwn(names, slug) ? names[slug] : ""))
    .filter(Boolean)
    .join(", ");
}

/**
 * The whole catalog's list, cached for an hour like the sitemap. Empty string
 * when the backend did not answer (kept a minute, not an hour).
 * @param {string} locale
 * @returns {Promise<string>}
 */
export async function siteTopCategoryList(locale) {
  "use cache";
  const producers = await catalogForCache();
  return producers ? topCategoryList(producers, locale) : "";
}
