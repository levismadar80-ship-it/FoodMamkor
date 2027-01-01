// @ts-check
import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import ProducersClient from "@/components/ProducersClient";
import DropEmptySearchParams from "@/components/DropEmptySearchParams";
import { SkeletonProducerGrid } from "@/components/Skeleton";
import { clampPage } from "@/lib/pagination";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { slimCardList } from "@/lib/delivery-fee";
import { fetchChipGate } from "@/lib/chip-gate-ssr";
import { buildAlternates, buildEntityTitle, urlForLocalePath, OG_LOCALE } from "@/lib/i18n-seo";
import { brandNameFor } from "@/lib/constants";
import { RATING_SORT_THRESHOLD, isRatingSortEnabled } from "@/lib/rating-gate";
import { siteOgImageUrl } from "@/lib/og-site-image";
import { siteTopCategoryList } from "@/lib/top-categories"; // MEH-4459
import { redirect } from "@/i18n/navigation";
import { resolveCategoryParams } from "@/lib/category-param";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";
import { buildItemListNode, serializeJsonLd } from "@/lib/seo";
import { producerPath } from "@/lib/producer-path";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Public paginated index (MEH-23). Server-rendered so crawlers can
 * walk the full catalog via /producers?page=N. Homepage stays curated
 * (hero, categories, recently viewed); this route is a pure list.
 *
 * 24 per page — 4 rows of 6 on desktop at the default grid width.
 * Client-side filter chips live in ProducersClient; they re-fetch
 * against the same /producers API without breaking SSR for crawlers.
 */

const PER_PAGE = LISTING_PAGE_SIZE;

// MEH-1876: the second of two stacked cache layers. This number is NOT
// independent — it composes with the backend's `_PUBLIC_CATALOG_CACHE`
// (backend/app/routers/producers.py:88) as
//     revalidate + s-maxage + stale-while-revalidate = worst-case staleness
// because each refetch may be served a response the edge already held. At
// 30/30/30 that is 90s, the bound MEH-1876 was opened to restore; the old
// 60 + 60 + 300 measured ~6 minutes on staging, during which a removed offer
// stayed publicly visible. Changing either side alone re-opens the gap.
const CATALOG_REVALIDATE_SECONDS = 30;

// MEH-3193: a backend failure is an error, not an empty catalogue. Returning
// {items: [], total: 0} here served "0 businesses" with a 200 — cached for
// CATALOG_REVALIDATE_SECONDS and indexable — the class MEH-2101 removed from
// the business page. Throwing reaches app/[locale]/error.js instead.
// serverFetch adds the timeout + transient retry plain fetch lacked.
async function fetchPage(page) {
  const offset = (page - 1) * PER_PAGE;
  const res = await serverFetch(
    `${API_URL}/producers?limit=${PER_PAGE}&offset=${offset}`,
    { next: { revalidate: CATALOG_REVALIDATE_SECONDS } },
  );
  if (!res.ok) throw new Error(`GET /producers ${res.status}`);
  // `count` is null when the header is missing or unreadable: not the same as 0.
  const raw = res.headers.get("x-total-count");
  const count = raw && /^\d+$/.test(raw) ? Number(raw) : null;
  const items = await res.json();
  // MEH-3891: the cards need only the distinct delivery fees, not every city.
  return { items: Array.isArray(items) ? slimCardList(items) : [], total: count ?? 0, count };
}

/**
 * MEH-1864: is a sort-by-rating control worth offering at all?
 *
 * One extra SSR request against the SAME endpoint, cached for
 * CATALOG_REVALIDATE_SECONDS alongside the page fetch (MEH-1876 moved this off
 * a hardcoded 60) — no new backend surface, no client-side cost. `?sort=rating`
 * orders reviewed businesses strictly above unreviewed ones, so counting the
 * reviewed rows inside a RATING_SORT_THRESHOLD-sized window answers
 * "are there >= threshold reviewed businesses?" exactly (see lib/rating-gate.js).
 *
 * Fail-closed: any network/parse error hides the rating sort rather than
 * offering an ordering we could not verify has data behind it.
 */
async function fetchRatingSortEnabled() {
  try {
    const res = await serverFetch(
      `${API_URL}/producers?sort=rating&limit=${RATING_SORT_THRESHOLD}&offset=0`,
      { next: { revalidate: CATALOG_REVALIDATE_SECONDS } },
    );
    if (!res.ok) return false;
    const items = await res.json();
    return isRatingSortEnabled(items);
  } catch {
    // serverFetch reported a failed read; the list keeps its default sort
    return false;
  }
}

/**
 * MEH-4063: what the filter rows need for their first paint, so the category
 * row and the count-gated chips are in the server HTML and do not push the
 * list down when the browser's own reads land. Each fails soft to null, which
 * ProducersClient reads as "no server answer": it then waits for its own
 * read, exactly as before.
 */
async function fetchCategoryRow() {
  try {
    const res = await serverFetch(`${API_URL}/categories`, { next: { revalidate: CATALOG_REVALIDATE_SECONDS } });
    if (!res.ok) return null;
    const json = await res.json();
    return Array.isArray(json) ? json : null;
  } catch {
    // serverFetch reported a failed read; null means the browser reads the categories after load
    return null;
  }
}

// MEH-476 PR 3b2: per-locale title + per-page hreflang. Canonical uses
// buildAlternates for /producers root; ?page=N variants get their own
// canonical built by hand since query strings aren't part of urlForLocalePath's
// path argument convention.
export async function generateMetadata(props) {
  const params = await props.params;
  const { locale } = params;
  const searchParams = await props.searchParams;
  const page = clampPage(Number(searchParams?.page) || 1, 999);

  const t = await getTranslations({ locale, namespace: "producers" });
  const indexLabel = t("title.all");
  const title =
    page === 1 ? indexLabel : t("title.page", { label: indexLabel, page: String(page) });

  // Build alternates from /producers, then for paginated variants append
  // ?page=N to BOTH canonical and every languages URL so each EN/HE
  // page-N variant declares the matching EN/HE page-N variant as its
  // cross-locale alternate (instead of pointing to the page-1 root).
  const alternates = buildAlternates("/producers", locale);
  if (page > 1) {
    const suffix = `?page=${page}`;
    alternates.canonical = `${alternates.canonical}${suffix}`;
    alternates.languages = Object.fromEntries(
      Object.entries(alternates.languages).map(([k, v]) => [k, `${v}${suffix}`]),
    );
  }

  // og/twitter get no template from Next.js, so they carry the brand themselves.
  const socialTitle = buildEntityTitle(title, locale);

  // MEH-2634: "דפדפי" (feminine singular) → "גלו", the plural voice the rest
  // of the site uses. MEH-3170: the copy moved to messages/*.json verbatim.
  // MEH-4459: the categories with the most businesses now, so the line
  // follows the catalog (Sapir 08/12). No answer → the line without them.
  const types = await siteTopCategoryList(locale);
  const description = types
    ? t("index_meta.description_types", { types })
    : t("index_meta.description");

  // A page past the end has no businesses: keep it out of search. A failed
  // read says nothing about the end, so it changes nothing.
  const listed = page > 1 ? await fetchPage(page).catch(() => /* a failed read says nothing about the end of the list, so it changes nothing */ null) : null;
  // An empty catalogue still has its page 1.
  const count = listed?.count ?? null;
  const pastEnd = count !== null && page > Math.max(1, Math.ceil(count / PER_PAGE));

  return {
    ...(pastEnd ? { robots: { index: false, follow: true } } : {}),
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title,
    description,
    // MEH-740: per-page openGraph + self og:url (was inheriting layout root).
    // url reuses alternates.canonical so paginated ?page=N variants stay self.
    openGraph: {
      title: socialTitle,
      description,
      type: "website",
      url: alternates.canonical,
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    // MEH-1060 (SEO-10): explicit Twitter card mirroring og (was inheriting the
    // layout's generic site card).
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [siteOgImageUrl(locale)],
    },
    alternates,
  };
}

export default async function ProducersIndexPage(props) {
  const searchParams = await props.searchParams;
  const requestedPage = Math.max(1, Math.floor(Number(searchParams?.page) || 1));
  const [{ items, total }, ratingSortEnabled, categories, chipGate] = await Promise.all([
    fetchPage(requestedPage),
    fetchRatingSortEnabled(),
    fetchCategoryRow(),
    fetchChipGate(CATALOG_REVALIDATE_SECONDS),
  ]);
  // Review 15/12: ?category= must name real categories, or the list (0) and
  // the chips («כל הקטגוריות») disagree. A slug becomes its id, an unknown
  // value is dropped (lib/category-param.js).
  const rawCategories = [].concat(searchParams?.category ?? []).map(String);
  const { ids: categoryIds, changed } = resolveCategoryParams(rawCategories, categories);
  if (changed) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(searchParams ?? {})) {
      if (key === "category") continue;
      for (const v of [].concat(value)) query.append(key, String(v));
    }
    for (const id of categoryIds) query.append("category", id);
    const { locale } = await props.params;
    const qs = query.toString();
    redirect({ href: qs ? `/producers?${qs}` : "/producers", locale });
  }
  const { locale: pageLocale } = await props.params;
  const t = await getTranslations({ locale: pageLocale, namespace: "producers" });
  const listUrl = urlForLocalePath("/producers", pageLocale);
  const totalPages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = clampPage(requestedPage, totalPages);
  // The filters run in the browser, so with one the list below is not `items`.
  const filtered = Object.keys(searchParams ?? {}).some((key) => key !== "page");

  // Phone: the sticky search and category rail (ProducersClient's
  // producers-sticky-controls) has the div below as its containing block. With
  // a short result list it ended right after the cards while <main>
  // (min-h-svh) went on, so the rail slid under the header over an empty page.
  // max-md:min-h-svh keeps the rail pinned until <main> itself ends.
  return (
    <div className="max-w-7xl mx-auto px-4 pb-8 pt-3 md:pt-8 max-md:min-h-svh">
      {items.length > 0 && !filtered ? (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd({
          "@context": "https://schema.org",
          ...buildItemListNode({
            name: t("title.all"),
            pageUrl: page > 1 ? `${listUrl}?page=${page}` : listUrl,
            items: items.map((p) => ({ name: p.name, url: urlForLocalePath(producerPath(p), pageLocale) })),
          }),
        }) }} />
      ) : null}
      {/* data-route-loader: no footer until the list is in (globals.css). The
          placeholder is shorter than the list, so the footer sat on screen for
          a reader who had scrolled, and the cards pushed it away. */}
      <Suspense fallback={<div data-route-loader=""><SkeletonProducerGrid followsView count={8} /></div>}>
        <ProducersClient
          initialItems={items}
          initialTotal={total}
          initialPage={page}
          totalPages={totalPages}
          perPage={PER_PAGE}
          ratingSortEnabled={ratingSortEnabled}
          initialCategories={categories}
          initialChipGate={chipGate}
        />
      </Suspense>
      {/* MEH-3153: an Enter before hydration submits «?q=» natively; drop it. */}
      <DropEmptySearchParams names={["q"]} />
    </div>
  );
}
