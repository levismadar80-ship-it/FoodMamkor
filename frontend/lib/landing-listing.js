// @ts-check
/**
 * Module:   landing-listing
 * Purpose:  The two reads the MEH-4406 landing pages make — a filtered
 *           /producers listing with its total, and the category list — with
 *           the MEH-1754 failure semantics in one place.
 * Touches:  GET /producers, GET /categories (read-only).
 *           Also the pages' shared metadata (landingMetadata).
 * Does NOT: count anything itself (lib/catalog-counts.js, one read for every
 *           count) · decide the threshold or the paths (lib/region-pages.js).
 *           Shared on purpose by the MEH-2790 cell route and (metadata only)
 *           the diet pages: a change to fetchListing's failure semantics
 *           changes when THEIR pages 404 and de-index too (MEH-1754).
 * Related:  app/[locale]/producers/[category]/page.js,
 *           app/[locale]/producers/region/[region]/page.js.
 * History:  MEH-4406 (creation, 2026-12-07).
 */
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { PRODUCER_CACHE } from "@/lib/producer-cache"; // MEH-4637
import { readCatalogCounts } from "@/lib/catalog-counts";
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
 */
export async function fetchListing(query, limit) {
  const url = `${API_URL}/producers?${query ? `${query}&` : ""}limit=${limit}&offset=0`;
  const res = await serverFetch(url, PRODUCER_CACHE);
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
 * The catalog's counts for the chips of a landing page. Fails OPEN: an unread
 * catalog drops the chips (a lost internal link is cosmetic, a 500 over an
 * unrelated sibling is not).
 *
 * @returns {Promise<Pick<import("@/lib/catalog-counts").CatalogCounts, "category" | "region" | "cell" | "diet">>}
 */
export async function siblingCounts() {
  return (await readCatalogCounts()) ?? NO_COUNTS;
}
const NO_COUNTS = Object.freeze({ category: () => 0, region: () => 0, cell: () => 0, diet: () => 0 });

/**
 * The national total that gates a category's page. The SAME count as its
 * links (categoryTotals), so a link cannot lead to this page's 404. An unread
 * catalog throws: unknown is not "under the threshold" (MEH-1754).
 * @param {number | string} categoryId
 */
export async function categoryGateTotal(categoryId) {
  const counts = await readCatalogCounts();
  if (!counts) throw Object.assign(new Error("category count unavailable — refusing to infer an empty result"), { status: 502 });
  return counts.category(categoryId);
}

/**
 * MEH-4605: the national total of each category, keyed by id, for
 * lib/region-pages.js categoryHref(). The same count (lib/catalog-counts.js)
 * as the category page's gate and chips, so the business page and the category
 * page agree on which category pages exist. Fails open to 0 per category,
 * which keeps that link on the always-200 /producers?category=<id>.
 *
 * @param {Array<{ id?: number | string | null, slug?: string | null } | null | undefined>} categories
 * @param {{ directory?: boolean }} [options] A directory cannot present an
 *   unread catalog as an empty one: it throws.
 * @returns {Promise<Record<string, number>>}
 */
export async function categoryTotals(categories, { directory = false } = {}) {
  const rows = (categories || []).filter((c) => c?.id != null && c.slug);
  if (rows.length === 0) return {};
  const counts = await readCatalogCounts();
  if (directory && !counts) throw new Error("Category directory counts unavailable");
  return Object.fromEntries(rows.map((c) => [String(c?.id), counts?.category(c?.id) ?? 0]));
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
