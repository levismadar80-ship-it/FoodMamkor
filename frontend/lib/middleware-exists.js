// @ts-check
/**
 * Module:   middleware-exists
 * Purpose:  Existence checks the middleware runs so a missing recipe or an
 *           unservable category × region page answers a REAL 404 instead of
 *           a streamed 200 (their notFound() runs after the shell flushes).
 * Does NOT: decide the page's content — the pages keep their own resolvers
 *           (`[slug]/recipes/[recipe_id]/page.jsx` getJson,
 *           `producers/[category]/[region]/page.js` resolveCell). It mirrors
 *           their "answered absence" cases, plus one more: a 422 (malformed
 *           recipe id), which the page throws on, is a 404 here too.
 * Cost:     /categories is limited to 60/min per IP and every middleware
 *           request shares Vercel's IP, so the list is memoised per isolate
 *           for CATEGORIES_TTL_MS (the page itself caches it for 300 s).
 * Contract: fail OPEN. Only an answered absence returns false; a 5xx, a 429,
 *           a timeout or a missing X-Total-Count returns true and the page
 *           runs as before (same rule as dietPageExists in middleware.js).
 * History:  MEH-2977 siblings (14/11/2026) — measured on production:
 *           /<slug>/recipes/<missing>, /producers/<cat>/<region> missing → 200.
 *           MEH-3342: a recipe under a renamed business's old slug → 301.
 */
import { REGION_PAGE_MIN, RESERVED_CATEGORY_SLUGS, getRegion, regionCitiesQuery } from "./region-pages";
import { isSlugShaped } from "./slug";
import { isOwnerPreview } from "./owner-preview";
import { cachedLookup, existenceFetch } from "./existence-lookup";

/**
 * MEH-3336: the only slug a `slug_moved` 404 may send us to — plain Latin, so
 * a hostile body can never turn the 301 into an off-site or path-escape jump.
 */
const SLUG_CHARS = /^[a-z0-9-]+$/;
/** @param {string} slug — Latin words joined by single hyphens, as minted since MEH-3336. */
const isMovedSlugShape = (slug) =>
  SLUG_CHARS.test(slug) && !slug.startsWith("-") && !slug.endsWith("-") && !slug.includes("--");

/**
 * The business's current slug from a `slug_moved` 404 body, else null.
 * @param {Response} res
 * @returns {Promise<string | null>}
 */
export async function movedSlugOf(res) {
  try {
    const d = (await res.json())?.detail;
    if (d?.code === "slug_moved" && typeof d.slug === "string" && isMovedSlugShape(d.slug)) {
      return d.slug;
    }
  } catch {
    // Not JSON — a plain miss.
  }
  return null;
}
const CATEGORIES_TTL_MS = 300_000;
/** @type {{ at: number, rows: Array<{ id: unknown, slug: string }> } | null} */
let categoriesMemo = null;

/** Test hook: forget the memoised category list. */
export function _resetCategoriesMemo() {
  categoriesMemo = null;
}

/**
 * @param {string} url
 * @param {(msg: string, err?: unknown) => void} report
 * @returns {Promise<Response | null>} null when the fetch threw
 */
async function get(url, report) {
  try {
    // MEH-4605: the 3 s bound plus the timeout breaker (lib/existence-lookup.js).
    return await existenceFetch(url);
  } catch (err) {
    report(`fetch threw for ${url} — failing open`, err);
    return null;
  }
}

/**
 * /<slug>/recipes/<id>. The page 404s on a 404 or 410 from the recipe
 * endpoint (410 = business deleted); 422 is a malformed id. MEH-3342: a 404
 * that names the business's new slug returns `{ moved }`, the path the
 * middleware 301s to (same shape as producerExists, MEH-3336).
 * @param {string} apiUrl @param {string} slug @param {string} recipeId
 * @param {(msg: string, err?: unknown) => void} report
 * @returns {Promise<boolean | { moved: string }>}
 */
export async function recipeExists(apiUrl, slug, recipeId, report) {
  const url = `${apiUrl}/producers/${encodeURIComponent(slug)}/recipes/${encodeURIComponent(recipeId)}`;
  const res = await get(url, report);
  if (!res) return true;
  if (res.status === 404) {
    const moved = await movedSlugOf(res);
    return moved ? { moved: `${moved}/recipes/${encodeURIComponent(recipeId)}` } : false;
  }
  if (res.status === 410 || res.status === 422) return false;
  if (!res.ok) report(`backend answered ${res.status} for ${url} — failing open`);
  return true;
}

/**
 * /producers/<categorySlug>/<regionKey>: absent for an unknown region (no
 * fetch), an unknown category slug, or a READ count under REGION_PAGE_MIN.
 * @param {string} apiUrl @param {string} categorySlug @param {string} regionKey
 * @param {(msg: string, err?: unknown) => void} report
 */
export async function regionCellExists(apiUrl, categorySlug, regionKey, report) {
  if (!getRegion(regionKey)) return false;
  const category = await categoryBySlug(apiUrl, categorySlug, report);
  if (category === UNKNOWN) return true;
  if (!category) return false;
  return listingReachesMin(apiUrl, `category=${encodeURIComponent(String(category.id))}&${regionCitiesQuery(regionKey)}`, report);
}

/**
 * MEH-4406: /producers/<categorySlug> — the national category page. Absent
 * for a reserved slug (diet, holiday, region: no fetch), an unknown slug, or
 * a READ count under REGION_PAGE_MIN. Everything unanswered fails open.
 * @param {string} apiUrl @param {string} categorySlug
 * @param {(msg: string, err?: unknown) => void} report
 */
export async function categoryPageExists(apiUrl, categorySlug, report) {
  if (RESERVED_CATEGORY_SLUGS.includes(categorySlug)) return false;
  const category = await categoryBySlug(apiUrl, categorySlug, report);
  if (category === UNKNOWN) return true;
  if (!category) return false;
  return listingReachesMin(apiUrl, `category=${encodeURIComponent(String(category.id))}`, report);
}

/**
 * MEH-4406: /producers/region/<regionKey> — every business in a region.
 * Absent for an unknown region (no fetch) or a READ count under the minimum.
 * @param {string} apiUrl @param {string} regionKey
 * @param {(msg: string, err?: unknown) => void} report
 */
export async function regionOnlyPageExists(apiUrl, regionKey, report) {
  if (!getRegion(regionKey)) return false;
  return listingReachesMin(apiUrl, regionCitiesQuery(regionKey), report);
}

const UNKNOWN = Symbol("unknown");

/** The category row for a slug, null for an answered absence, UNKNOWN on any fault. */
async function categoryBySlug(apiUrl, categorySlug, report) {
  let categories = categoriesMemo && Date.now() - categoriesMemo.at < CATEGORIES_TTL_MS
    ? categoriesMemo.rows
    : null;
  if (!categories) {
    const catRes = await get(`${apiUrl}/categories`, report);
    if (!catRes || !catRes.ok) return UNKNOWN;
    try {
      categories = await catRes.json();
    } catch {
      return UNKNOWN;
    }
    if (!Array.isArray(categories)) return UNKNOWN;
    categoriesMemo = { at: Date.now(), rows: categories };
  }
  return categories.find((c) => c && c.slug === categorySlug) ?? null;
}

/**
 * true when the filtered listing has >= REGION_PAGE_MIN, or when unknown.
 * MEH-4467: an answered count is reused for 60 s like the lookups below; every
 * view and every bot hit asked the server for a list. Unknown is never kept.
 */
async function listingReachesMin(apiUrl, query, report) {
  const url = `${apiUrl}/producers?${query}&limit=1&offset=0`;
  return cachedLookup(url, async () => {
    const res = await get(url, report);
    const raw = res?.ok ? (res.headers?.get?.("x-total-count") ?? null) : null;
    const total = Number(raw);
    // Number("") is 0: a blank header is "unknown", never "zero" (MEH-1754).
    if (raw === null || raw.trim() === "" || !Number.isFinite(total)) return { value: true, keep: false };
    return { value: total >= REGION_PAGE_MIN, keep: true };
  });
}

/**
 * MEH-3708: the /producer/<id> lookup, which also learns where the business
 * now lives. Returns false for an answered absence (404 / 422, the MEH-3024
 * real 404), `{ slug }` when the business has a slug the caller may redirect
 * to, and true otherwise (no slug, a body that is not JSON, or any backend
 * fault — fail OPEN, the id page renders as before).
 *
 * The slug comes from our own backend, but it still decides a Location
 * header, so the caller checks it with `isRedirectSlug` (the same shape gate
 * the root [slug] route uses) before following it.
 * @param {string} apiUrl
 * @param {string} id — already decoded
 * @param {(msg: string, err?: unknown) => void} report
 * @returns {Promise<boolean | { slug: string }>}
 */
export async function producerIdTarget(apiUrl, id, report) {
  const url = `${apiUrl}/producers/${encodeURIComponent(id)}`;
  // MEH-4605: an answered lookup is reused for 60 s (lib/existence-lookup.js);
  // a fault is never kept.
  return cachedLookup(url, async () => {
    try {
      const res = await existenceFetch(url);
      if (res.status === 404 || res.status === 422) return { value: false, keep: true };
      if (!res.ok) {
        report(`backend answered ${res.status} for ${url} — failing open`);
        return { value: true, keep: false };
      }
      try {
        const slug = (await res.json())?.slug;
        return { value: typeof slug === "string" && slug ? { slug } : true, keep: true };
      } catch {
        return { value: true, keep: false };
      }
    } catch (err) {
      report(`fetch threw for ${url} — failing open`, err);
      return { value: true, keep: false };
    }
  });
}

/** MEH-3708: a permanent redirect that keeps the method (308, not 301). */
export const PERMANENT_REDIRECT = 308;

/**
 * MEH-3708: the URL a /producer/<id> request goes to when the business has a
 * slug — /{slug} (he, no prefix) or /{locale}/{slug}, the query kept (the URL
 * is cloned). null when the id page should render instead:
 *   - the slug is not one the root [slug] route would serve (a static route,
 *     a dot, a slash — the shape gate is lib/slug.js isSlugShaped);
 *   - ?preview=1 (lib/owner-preview.js): the id page renders from the client
 *     fetch, which the fixture-backed VRT and flow specs stub.
 * @param {any} nextUrl — request.nextUrl (cloned here, never mutated)
 * @param {string | undefined} locale — the request's prefix, if any
 * @param {string} slug
 * @param {Set<string>} staticRoutes
 * @returns {any} a URL, or null
 */
export function producerSlugUrl(nextUrl, locale, slug, staticRoutes) {
  if (staticRoutes.has(slug.toLowerCase()) || !isSlugShaped(slug)) return null;
  if (isOwnerPreview(nextUrl.searchParams)) return null;
  const to = nextUrl.clone();
  const prefix = locale ? `/${locale}` : "";
  to.pathname = `${prefix}/${encodeURIComponent(slug)}`;
  return to;
}
