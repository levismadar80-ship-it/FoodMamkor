// @ts-check
import { cache } from "react";
import { notFound } from "next/navigation";
import ProducerDetail from "@/app/[locale]/producer/[id]/ProducerDetail";
import { buildProducerMetadata, buildJsonLd, buildTitleNoBrand, serializeJsonLd } from "@/lib/seo";
import { API_URL } from "@/lib/env";
import * as Sentry from "@sentry/nextjs";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry
import { excerptFromReviewsPage } from "@/lib/review-excerpt";
import { buildUntranslatedEntityMeta, buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";
// MEH-1119: isSlugShaped (+ its RESERVED / SLUG_SHAPE / SCANNER_PREFIXES) moved
// to lib/slug.js — a non-Page `export` in a page.js file breaks the Next Page
// type contract under `next build --webpack`. The test imports it from there.
import { isSlugShaped, decodeSlugParam } from "@/lib/slug";
import ProducerGone from "./ProducerGone";
// MEH-4452: the «other businesses» band, read with the page.
import { getOtherBusinesses } from "./get-other-businesses";
// MEH-4605: whether the primary category's own page exists, for its links.
import { categoryTotals } from "@/lib/landing-listing";
import { ACTIVITY_CACHE, PRODUCER_CACHE } from "@/lib/producer-cache"; // MEH-4637
import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import { routePageMessages } from "@/lib/client-messages";

// MEH-4088: the page's messages, mounted below the awaits so they sit in the
// per-request part — not in the layout segment every business card prefetches.
const PAGE_MESSAGES = routePageMessages("[slug]");

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-2534: what the resolver returns for a 410 — the URL of a business that
// was deleted (backend `retired_slugs`). Not `null`: that still means "never
// existed" and stays notFound().
const GONE = { gone: true };

// MEH-1754: `null` means ONE thing — this business does not exist. Every other
// failure throws, so it reaches app/[locale]/error.js (Hebrew copy + retry +
// Sentry) and the response carries a 5xx.
//
// The old shape returned `null` for `!res.ok` and swallowed the catch, so a 404,
// a 500, a 429 and an 8s timeout were indistinguishable — all four rendered a
// silent 404 with no stack, no Sentry event and no error status. That is not
// only a debugging problem: a 404 tells Google the page is GONE and it starts
// de-indexing, while a 5xx says "try later". A two-hour backend wobble could
// therefore cost business pages their search presence for weeks, and Next
// caches the notFound() result on top (vercel/next.js#79497).
//
// Do NOT reintroduce a bare `catch` here. Swallowing is what made the 28/07
// incident invisible for four hours.
// One read per request for generateMetadata + the page (React.cache):
// serverFetch's timeout signal turns off Next's own fetch dedupe
// (Vercel React best practices «server-cache-react», 15/12/2026 audit).
const getProducerBySlug = cache(async function getProducerBySlug(slug) {
  if (!isSlugShaped(slug)) return null;
  const url = `${API_URL}/producers/by-slug/${encodeURIComponent(slug)}`;
  const res = await serverFetch(url, PRODUCER_CACHE);
  // The one genuine not-found. Only a 404 may become notFound().
  if (res.status === 404) return null;
  // MEH-2534: the business existed and was deleted — its own page, not a 404.
  if (res.status === 410) return GONE;
  if (!res.ok) {
    /** @type {Error & { status?: number, slug?: string }} */
    const err = new Error(
      `producer by-slug lookup failed: ${res.status} ${res.statusText} (slug=${slug})`
    );
    // Read by Sentry in app/[locale]/error.js; keeps slug+status on the event.
    err.status = res.status;
    err.slug = slug;
    throw err;
  }
  return res.json();
});

// MEH-3819: the page's events, experiences and open group buys, read on the
// server with the producer, so the page arrives with them instead of inserting
// each list above the reviews and delivery a moment after it paints (≈ 0.8 CLS
// on a phone deep-linked to #reviews, 24/11). Same cache as the producer (MEH-4637).
// Any failure returns null and the browser reads them as before
// (useProducerActivities) — a missing list must never cost the page.
// A short timeout and no retry: these lists are not worth a slow first byte.
const ACTIVITIES_TIMEOUT_MS = 2500;
async function getProducerActivities(producerId, slug) {
  const id = encodeURIComponent(producerId);
  /** @param {string} path */
  const list = async (path) => {
    const res = await serverFetch(
      `${API_URL}${path}`,
      ACTIVITY_CACHE,
      { timeoutMs: ACTIVITIES_TIMEOUT_MS, retries: 0 },
    );
    if (!res.ok) throw Object.assign(new Error(`${path}: ${res.status}`), { status: res.status });
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  };
  try {
    // MEH-3836: recipes too, so «מתכונים» is in the server HTML instead of
    // landing above the reviews after the paint.
    const [events, experiences, groupBuys, recipes] = await Promise.all([
      list(`/events?producer_id=${id}`),
      list(`/experiences?producer_id=${id}`),
      list(`/group-buys?producer_id=${id}`),
      // A failed recipes read costs only the recipes (null → the browser
      // reads them), not the three lists above.
      slug ? list(`/producers/${encodeURIComponent(slug)}/recipes`).catch(() => null) : Promise.resolve([]),
    ]);
    return { events, experiences, groupBuys, ...(recipes ? { recipes } : {}) };
  } catch (err) {
    // Not silent: reported, and the browser reads the lists itself. A 429 is
    // the per-IP limit on the server's one egress address (SYSTEM_MAP «What
    // gives first» 3) — expected under a crawl, so not reported per page.
    if (err?.status !== 429) {
      Sentry.captureException(err, { level: "warning", extra: { producerId } });
    }
    return null;
  }
}

// MEH-3950 · MEH-4143: the review quote under the header, picked on the
// server so it is in the first frame. Read in the browser, it landed ~1.5 s
// after the page and pushed the contact card and everything under it down
// 116px on a phone (CLS 0.06–0.10). MEH-4452 (10/12): the same page-1 body
// also seeds the reviews list, so its rows and the rating bars are in the
// first frame too (read in the browser they grew the section by up to 72px
// after the paint). A business with no reviews makes no read (null). Any
// failure returns undefined and the browser reads it as before — a missing
// page must never cost the page. Same cache tag and the same short timeout
// as the activities above.
async function getFirstReviewsPage(producer) {
  if (!(producer?.reviews_count > 0)) return null;
  try {
    const res = await serverFetch(
      `${API_URL}/producers/${encodeURIComponent(producer.id)}/reviews?page=1`,
      PRODUCER_CACHE,
      { timeoutMs: ACTIVITIES_TIMEOUT_MS, retries: 0 },
    );
    if (!res.ok) throw Object.assign(new Error(`reviews: ${res.status}`), { status: res.status });
    const body = await res.json();
    if (!Array.isArray(body?.reviews)) throw new Error("reviews: no reviews array");
    return body;
  } catch (err) {
    // Reported like the activities above (a 429 is the per-IP limit under a
    // crawl, SYSTEM_MAP «What gives first» 3): a broken read would bring the
    // shift back on every business page.
    if (err?.status !== 429) {
      Sentry.captureException(err, { level: "warning", extra: { producerId: producer.id } });
    }
    return undefined;
  }
}

// MEH-476 PR 3b2: per-page hreflang for producer alias route. D1 title
// format ({name} | brand) applied per-locale; canonical + languages from
// buildAlternates. 404 returns notFound metadata with self-canonical so
// crawlers don't ingest a partial signal.
export async function generateMetadata(props) {
  const params = await props.params;
  const { locale } = params;
  const slug = decodeSlugParam(params.slug); // MEH-2534
  // MEH-1045: notFound() here (pre-streaming) returns a REAL 404 status.
  // A page-level notFound() alone streams a 200 + 404 UI because the
  // [locale] loading.js boundary flushes the shell first — bots would keep
  // crawling a soft-404. Only scanner-shaped paths get the hard 404;
  // slug-shaped misses keep the MEH-476 hreflang-carrying 404 metadata.
  // MEH-2109: that loading.js is gone; a page-level notFound() now answers a
  // real 404 as well (local build, 03/12). The early call stays: it is cheaper.
  if (!isSlugShaped(slug)) notFound();
  const producer = await getProducerBySlug(slug);
  const path = `/${params.slug}`; // the URL as requested (still encoded)
  // MEH-3638: Hebrew-only main content — no hreflang pair, /en is noindex.
  const { alternates, robots: untranslatedRobots } = buildUntranslatedEntityMeta(path, locale);

  if (!producer || producer === GONE) {
    // MEH-641: titleless entity treated as 404; SEO-worthless by design — see ticket for rationale.
    return {
      // title.absolute prevents layout's `%s | brand` template double-suffix.
      title: { absolute: buildEntityTitle(null, locale) },
      // MEH-476 followup: 404 paths should not be indexed even though
      // they still emit valid hreflang (so cross-locale 404s are linked).
      robots: { index: false, follow: false },
      alternates,
    };
  }

  const base = buildProducerMetadata(producer, locale);
  return {
    ...base,
    // MEH-3177: «{name} — {category} ב{city}» (the approved seo.producer.title_*
    // keys, brand stripped — the layout template `%s | <brand>` adds it,
    // MEH-2853). MEH-2853 had reduced this to the bare name, dropping the
    // category + city that local searches match on.
    title: buildTitleNoBrand(producer, locale),
    openGraph: {
      ...base.openGraph,
      // MEH-2594: the page's own canonical — buildProducerMetadata's url is
      // always the Hebrew one, so /en/<slug> shared as the Hebrew page.
      url: alternates.canonical,
      locale: OG_LOCALE[locale],
    },
    alternates,
    ...(untranslatedRobots ? { robots: untranslatedRobots } : {}),
    // MEH-2952 chunk 3: a seeded test business answers by-slug with
    // `noindex: true` — its direct URL is for the golden-path run only.
    ...(producer.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

function ProducerJsonLd({ producer, locale, activities, categoryCounts }) {
  // MEH-3953: the page's events and experiences become `event` references.
  const jsonLd = buildJsonLd(producer, locale, activities, categoryCounts);
  if (!jsonLd) return null;
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }}
    />
  );
}

export default async function ProducerSlugPage(props) {
  const params = await props.params;
  const slug = decodeSlugParam(params.slug); // MEH-2534
  const producer = await getProducerBySlug(slug);
  if (!producer) notFound();
  if (producer === GONE) return <ProducerGone />;
  const [activities, reviewsPage, otherBusinesses, categoryCounts] = await Promise.all([
    getProducerActivities(producer.id, producer.slug),
    getFirstReviewsPage(producer),
    getOtherBusinesses(producer),
    // MEH-4605: one cached count (the category page's own chip read); a failed
    // read is 0, which keeps the links on /producers?category=<id>.
    categoryTotals(producer.categories?.slice(0, 1) ?? []),
  ]);
  // null = no reviews (no quote), undefined = not read (the browser reads it).
  const reviewExcerpt = reviewsPage ? excerptFromReviewsPage(reviewsPage) : reviewsPage;

  return (
    <>
      {/* MEH-2952 chunk 3: no structured data for a test business. */}
      {producer.noindex ? null : <ProducerJsonLd producer={producer} locale={params.locale} activities={activities} categoryCounts={categoryCounts} />}
      {/*
        MEH-1151: `key={params.slug}` forces a full remount on slug→slug
        navigation within this same [slug] route segment. Without it, React
        reuses the ProducerDetail instance, so useProducerData's
        `useState(initialProducer)` (seed-once) keeps the previous producer
        and its fetch effect short-circuits on `if (initialProducer) return`
        — the page stays stuck on business A while the URL is already B
        (e.g. via a "similar producers" card). Remount re-seeds state fresh.
      */}
      <RouteMessagesProvider pick={PAGE_MESSAGES}>
        <ProducerDetail
          key={slug}
          initialProducer={producer}
          initialActivities={activities}
          initialReviewExcerpt={reviewExcerpt}
          initialReviewsPage={reviewsPage ?? null}
          initialOtherBusinesses={otherBusinesses}
          initialCategoryTotals={categoryCounts}
          fetchPath={`/producers/by-slug/${encodeURIComponent(slug)}`}
        />
      </RouteMessagesProvider>
    </>
  );
}
