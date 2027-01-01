// @ts-check
/**
 * Module:   region-pages
 * Purpose:  Single owner of the category x region landing pages (MEH-2790) —
 *           the threshold, the path shape, the region lookup, and the link
 *           for a category (categoryHref, MEH-4605). Consumed by the routes
 *           (app/[locale]/producers/[category]/...) and by sitemap.js, which
 *           must agree with it exactly.
 * Touches:  nothing — pure data + pure helpers, no React, no fetch.
 * Does NOT: own the region → cities mapping (backend/app/data/regions.py is the SoT, per
 *           MEH-1256), the category slugs (the backend owns those —
 *           CategoryOut.slug, MEH-2139), or the page copy (messages/*.json
 *           under `region_pages`).
 * Related:  lib/diet-pages.js (the module this mirrors); MEH-1204 §B
 *           (hub-and-spoke internal linking); MEH-1754 (a 404 must mean
 *           "genuinely absent").
 * History:  MEH-2790 (creation, 2026-11-07) · MEH-4605 (categoryHref).
 */
import { REGIONS } from "@/data/regions";

/**
 * A cell needs at least this many approved businesses before its page exists
 * at all. Below it the route returns a REAL 404 and the cell is withheld from
 * the sitemap and from every chip.
 *
 * Same number and same reasoning as DIET_PAGE_MIN (lib/diet-pages.js) and
 * MEH-1881's OPEN_NOW_CHIP_MIN: a landing page showing one lonely business is
 * a doorway page to Google and an insult to the business that happens to be
 * the only one on it. Deliberately a RUNTIME data gate, not a feature flag —
 * the page turns itself on when the catalog arrives, with nobody remembering
 * to flip anything.
 */
export const REGION_PAGE_MIN = 5;

/** The route path for a cell. English only — no Hebrew in URLs. */
export function regionPagePath(categorySlug, regionKey) {
  return `/producers/${categorySlug}/${regionKey}`;
}

/**
 * MEH-4406: a category across the whole country. Same threshold as a cell:
 * with 29 businesses (7/12) no category x region cell reaches 5, but two
 * categories do nationally, so this is the page that can exist today.
 */
export function categoryPagePath(categorySlug) {
  return `/producers/${categorySlug}`;
}

/**
 * MEH-4605: THE link for a category, everywhere a page links one (the
 * business page's breadcrumb and meta line, its JSON-LD BreadcrumbList, the
 * holiday page's «to all of them» link).
 *
 * The national category page when it exists — a slug that is not reserved and
 * a KNOWN national total at or above REGION_PAGE_MIN, the same gate the route
 * (app/[locale]/producers/[category]/page.js), middleware.js
 * (categoryPageExists) and sitemap.js apply. Otherwise the filtered list,
 * which always answers 200: a link must never lead to that page's real 404.
 *
 * `total` is the caller's read of `GET /producers?category=<id>` X-Total-Count
 * (on the server: lib/landing-listing.js categoryTotals); unknown → fallback.
 * /producers?category=<id> renders the unfiltered first page on the server
 * and canonicalises to /producers, so to a crawler it is the hub, not the
 * category — which is why the page wins whenever it is there.
 *
 * @param {{ id?: number | string | null, slug?: string | null } | null | undefined} category
 * @param {number | null | undefined} total
 */
export function categoryHref(category, total) {
  const slug = category?.slug;
  if (slug && !RESERVED_CATEGORY_SLUGS.includes(slug) && Number(total) >= REGION_PAGE_MIN) {
    return categoryPagePath(slug);
  }
  return `/producers?category=${encodeURIComponent(String(category?.id ?? ""))}`;
}

/** MEH-4406: every business LOCATED in a region (`?cities=`), any category. */
export function regionOnlyPagePath(regionKey) {
  return `/producers/region/${regionKey}`;
}

/** The `?cities=a&cities=b` query for a region; empty string for an unknown key. */
export function regionCitiesQuery(regionKey) {
  return regionCities(regionKey)
    .map((city) => `cities=${encodeURIComponent(city)}`)
    .join("&");
}

/** The region entry for a key, or null. `null` is the 404 signal. */
export function getRegion(regionKey) {
  return REGIONS.find((r) => r.key === regionKey) ?? null;
}

/** Every region key, in data/regions.js order. */
export const REGION_KEYS = REGIONS.map((r) => r.key);

/**
 * RESERVED PATH. `/producers/diet/<slug>` is the MEH-1935 diet route and must
 * keep resolving there, so no category slug may ever be "diet" — in Next's
 * App Router a static segment wins over a dynamic one, but a category with
 * this slug would still be unreachable, which is a silent content bug rather
 * than an error. The registry test asserts the backend never mints it.
 */
// MEH-4285: "holiday" is the holiday-page segment, reserved the same way.
// MEH-4406: "region" is the region-only page segment (/producers/region/<key>).
// MEH-4406: "season" is the season hub (/producers/season).
export const RESERVED_CATEGORY_SLUGS = ["diet", "holiday", "region", "season"];

/**
 * The cities whose businesses belong on a region's page.
 *
 * Returned as a plain array so the caller can spread it into repeated
 * `?cities=` params. The backend caps the list at 40 and 422s above it; the
 * largest region here is ~18, so the cap is headroom, not a constraint.
 */
export function regionCities(regionKey) {
  return getRegion(regionKey)?.cities ?? [];
}
