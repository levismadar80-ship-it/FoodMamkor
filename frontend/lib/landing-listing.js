// @ts-check
/**
 * Module:   landing-listing
 * Purpose:  The two reads the MEH-4406 landing pages make — a filtered
 *           /producers listing with its total, and the category list — with
 *           the MEH-1754 failure semantics in one place.
 * Touches:  GET /producers, GET /categories (read-only).
 *           Also the pages' shared metadata (landingMetadata).
 * Does NOT: decide the threshold or the paths (lib/region-pages.js).
 *           Shared on purpose by the MEH-2790 cell route and (metadata only)
 *           the diet pages: a change to fetchListing's failure semantics
 *           changes when THEIR pages 404 and de-index too (MEH-1754).
 * Related:  app/[locale]/producers/[category]/page.js,
 *           app/[locale]/producers/region/[region]/page.js.
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { PRODUCERS_TAG, PRODUCER_REVALIDATE_S } from "@/lib/producer-cache"; // MEH-4637
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { brandNameFor } from "@/lib/constants";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { buildDietPageJsonLd } from "@/lib/seo";
import { producerPath } from "@/lib/producer-path";

/**
 * A filtered listing and its total.
 *
 * MEH-1754: the caller turns a total under the threshold into notFound(), and
 * a 404 starts de-indexing. So every failure to KNOW the total throws: a
 * non-2xx answer, and an absent or non-numeric X-Total-Count ("unknown" is not
 * "zero"). Never catch here and return an empty list.
 *
 * @param {string} query  the query string without `?`, e.g. "category=7"
 * @param {number} limit
 * @param {number} [revalidate]  seconds; siblings use SIBLING_REVALIDATE_S
 */
export async function fetchListing(query, limit, revalidate = PRODUCER_REVALIDATE_S) {
  const url = `${API_URL}/producers?${query ? `${query}&` : ""}limit=${limit}&offset=0`;
  const res = await serverFetch(url, { next: { revalidate, tags: [PRODUCERS_TAG] } });
  if (!res.ok) {
    /** @type {Error & { status?: number }} */
    const err = new Error(`landing listing failed: ${res.status} ${res.statusText} (${query})`);
    err.status = res.status;
    throw err;
  }
  const rawTotal = res.headers.get("x-total-count");
  const total = Number(rawTotal);
  if (rawTotal === null || !Number.isFinite(total)) {
    /** @type {Error & { status?: number }} */
    const err = new Error(`landing listing missing X-Total-Count (${query}) — refusing to infer an empty result`);
    err.status = 502;
    throw err;
  }
  const items = await res.json();
  return { items: Array.isArray(items) ? items : [], total };
}

/**
 * A sibling's total for a chip. Fails OPEN to 0 (the chip is dropped): a lost
 * internal link is cosmetic, a 500 over an unrelated sibling is not.
 *
 * @param {string} query
 * @param {string} label  names the sibling in the warning
 */
// ~24 sibling counts per page render, all from Vercel's one IP against the
// backend's per-IP limit: cache them for an hour (a chip appearing an hour
// late is harmless; a 429 silently dropping chips between renders is not).
const SIBLING_REVALIDATE_S = 3600;
/** MEH-4605: the category page's own count cache (see categoryTotals).
 * MEH-4637: an hour, like the page; both carry the producers tag, so a
 * business change refreshes the two together. */
const CATEGORY_LINK_REVALIDATE_S = PRODUCER_REVALIDATE_S;

export function siblingTotal(query, label) {
  return fetchListing(query, 1, SIBLING_REVALIDATE_S)
    .then((r) => r.total)
    .catch((err) => {
      console.warn(`[landing] sibling count failed for ${label} — chip omitted (fail-open):`, err);
      return 0;
    });
}

/**
 * The category count/link eligibility cache. A 1-row request is intentionally
 * shared by the directory, business links and category-route threshold; the
 * category route's 24-row listing uses a different cache key.
 * @param {number | string | null | undefined} categoryId
 * @param {number} [limit]
 */
export function fetchCategoryListing(categoryId, limit = 1) {
  return fetchListing(`category=${encodeURIComponent(String(categoryId))}`, limit, CATEGORY_LINK_REVALIDATE_S);
}

/**
 * MEH-4605: the national total of each category, keyed by id, for
 * lib/region-pages.js categoryHref(). The SAME read (and cache entry) as the
 * category page's own chips above, so the business page and the category
 * page agree on which category pages exist. Fails open to 0 per category,
 * which keeps that link on the always-200 /producers?category=<id>.
 *
 * @param {Array<{ id?: number | string | null, slug?: string | null } | null | undefined>} categories
 * @param {{ directory?: boolean }} [options] When true, unknown counts are omitted,
 * and a directory with no confirmed positive count cannot present an outage as empty.
 * @returns {Promise<Record<string, number>>}
 */
export async function categoryTotals(categories, { directory = false } = {}) {
  const rows = (categories || []).filter((c) => c?.id != null && c.slug);
  // The link must not outlive the page: the category page itself reads its
  // count with the same cache and the same producers tag (MEH-4637), so a
  // 5 → 4 drop refreshes both at once.
  const totals = await Promise.all(
    rows.map((c) =>
      fetchCategoryListing(c?.id)
        .then((r) => r.total)
        .catch((error) => {
          console.warn(`[landing] category count failed for ${c?.slug} — ${directory ? "tile omitted" : "link falls back to the list"}:`, error);
          return null;
        }),
    ),
  );
  if (directory && totals.includes(null) && !totals.some((total) => total !== null && total > 0)) {
    // A partial result with only known zeros would also look falsely empty.
    throw new Error("Category directory counts unavailable");
  }
  return Object.fromEntries(rows.flatMap((c, i) => {
    const total = totals[i];
    return directory && total === null ? [] : [[String(c?.id), total ?? 0]];
  }));
}

/**
 * The category list. Throws on failure: the category and cell pages cannot resolve without it (the region page catches it, chips only).
 * @param {{ signal?: AbortSignal }} [options]
 */
export async function fetchLandingCategories({ signal } = {}) {
  const res = await serverFetch(`${API_URL}/categories`, { next: { revalidate: 300 }, signal });
  if (!res.ok) {
    /** @type {Error & { status?: number }} */
    const err = new Error(`categories lookup failed: ${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows : [];
}

/**
 * Metadata for a landing page: plain title (the layout adds the brand),
 * og/twitter carrying the brand themselves, the site OG image (MEH-3590: a
 * page-level openGraph replaces the layout's image), hreflang alternates.
 *
 * @param {{ title: string, description: string, path: string, locale: string }} args
 */
export function landingMetadata({ title, description, path, locale }) {
  const socialTitle = buildEntityTitle(title, locale);
  return {
    title,
    description,
    openGraph: {
      title: socialTitle,
      description,
      type: "website",
      url: urlForLocalePath(path, locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    twitter: { card: "summary_large_image", title: socialTitle, description, images: [siteOgImageUrl(locale)] },
    alternates: buildAlternates(path, locale),
  };
}

/**
 * JSON-LD (ItemList + BreadcrumbList) for a landing page: the same shape the
 * diet pages emit (buildDietPageJsonLd), one url per listed business.
 *
 * @param {{ heading: string, path: string, items: { name: string, slug?: string, id?: string | number }[], locale: string, producersLabel: string }} args
 */
export function landingJsonLd({ heading, path, items, locale, producersLabel }) {
  return buildDietPageJsonLd({
    label: heading,
    pageUrl: urlForLocalePath(path, locale),
    intro: "", // no editorial intro on these pages (MEH-1204 child C)
    faq: [],
    items: items.map((p) => ({ name: p.name, url: urlForLocalePath(producerPath(p), locale) })),
    locale,
    producersUrl: urlForLocalePath("/producers", locale),
    producersLabel,
  });
}

/**
 * The three strings every landing page body takes from `region_pages`.
 *
 * @param {(key: string, values?: object) => string} tCell  the `region_pages` translator
 * @param {number} total
 */
export function landingBodyLabels(tCell, total) {
  return {
    countLine: tCell("count_line", { count: total }),
    hubLabel: tCell("breadcrumb_producers"),
    backLabel: tCell("back_to_hub"),
  };
}
