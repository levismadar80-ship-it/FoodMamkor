// @ts-check
// Dynamic sitemap (LAUNCH_CHECKLIST week 1 — SEO).
// Next.js App Router reads the default export and serves it at /sitemap.xml.
// SITE_URL + API_URL helpers are validated by Zod at build time (lib/env.js).
// MEH-476: emits one entry per locale (HE no prefix, EN /en prefix) with
// alternates.languages on every entry so Google reads <xhtml:link> hreflang
// inline; complements <head> hreflang from MEH-476 PR 2.
import { cacheLife } from "next/cache";
import { SITE_URL, API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry
import { fetchAllProducers } from "@/lib/all-producers"; // MEH-3953: shared with /llms.txt
import { countCatalog } from "@/lib/catalog-counts"; // MEH-4467: the same counts as the pages
import { routing } from "@/i18n/routing";
// MEH-1574: single owner for the hreflang map. This file used to keep its own
// byte-identical copy of the same object — the exact two-owners drift class
// lib/i18n-seo.js:18 warns about. Import it; never re-declare it here.
import { HREFLANG_CODES } from "@/lib/i18n-seo";
// MEH-1935: the diet-landing config is the single owner of the slug set, the
// route path shape and the ≥5 threshold — never restate any of them here.
import {
  BACKED_DIET_PAGES,
  DIET_PAGE_MIN,
  dietPagePath,
} from "@/lib/diet-pages";
// MEH-2790: the category x region landing pages share one threshold and one
// path shape with the route, so both read them from here.
import {
  REGION_KEYS,
  REGION_PAGE_MIN,
  regionPagePath,
  categoryPagePath,
  regionOnlyPagePath,
} from "@/lib/region-pages";
// MEH-2369: the "something happening" hubs (and /rescue, MEH-3265) are listed only with supply.
import { HUBS, getAllHubCounts, hubBelongsInSitemap } from "@/lib/listing-supply";
// MEH-2478: one owner of "a group buy can still be joined" (open + before deadline).
import { isGroupBuyLive } from "@/lib/group-buy-join";
import { liveSitemapStaticPages } from "@/lib/sitemap-static";
import { storySitemapPages } from "@/lib/stories";
import { JOIN_TYPES, joinTypePath } from "@/lib/join-types";
import { isJoinTypeIndexable } from "@/lib/join-type-listing";
import { producerPath } from "@/lib/producer-path";
import { HOLIDAY_PAGE_MIN, holidayPagePath, holidayPages } from "@/lib/holiday-pages";

// localePrefix is "as-needed": defaultLocale (he) has no prefix; others get /<locale>.
function urlForLocale(path, locale) {
  const base = locale === routing.defaultLocale ? SITE_URL : `${SITE_URL}/${locale}`;
  return `${base}${encodePath(path)}`;
}

// MEH-3638: a sitemap <loc> must be URL-escaped (sitemaps.org; Google reads
// raw UTF-8 as an invalid URL). Organizer slugs are Hebrew, and a path may
// arrive already encoded — decode first so "%D7%A4" is not escaped twice.
// decodeURI leaves an escaped reserved character (%3F, %2F) as is, so one
// would be escaped twice; no slug can carry one (lib/slug.js SLUG_SHAPE).
function encodePath(path) {
  try {
    return encodeURI(decodeURI(path));
  } catch {
    return encodeURI(path);
  }
}

// MEH-3638: a page whose main content is user-written Hebrew (a business,
// recipe, event, organizer, experience, group buy) is listed once, in Hebrew,
// with no hreflang pair. Its /en twin translates only the chrome, carries
// `noindex` (lib/i18n-seo.js buildUntranslatedEntityMeta), and does not belong
// in the sitemap until real translated content exists (MEH-3637).
function sourceLanguageEntry(path, meta) {
  return [{ url: urlForLocale(path, routing.defaultLocale), ...meta }];
}

// A real timestamp → { lastModified }; null, missing or unparseable → {}.
function knownLastModified(value) {
  if (!value) return {};
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? {} : { lastModified: date };
}

// Expands one logical path into one sitemap entry per locale. Every entry
// carries the full alternates.languages map so Next.js emits an <xhtml:link>
// per locale inside every <url> block.
// MEH-1574: the `?? l` fallback mirrors buildAlternates (lib/i18n-seo.js:63) so
// both hreflang consumers degrade identically — a locale added to routing.locales
// without a HREFLANG_CODES entry emits its bare routing code instead of the
// `undefined` key this file used to produce.
function localizeEntry(path, meta) {
  const languages = Object.fromEntries(
    routing.locales.map((l) => [HREFLANG_CODES[l] ?? l, urlForLocale(path, l)]),
  );
  return routing.locales.map((locale) => ({
    url: urlForLocale(path, locale),
    ...meta,
    alternates: { languages },
  }));
}

// One clock for all the reads below. Each has its own 8 s limit, but they run one
// after another, so a slow API added up past the ~54 s Next gives a "use cache"
// function, and the whole build failed on /sitemap.xml (28/12/2026). Past the
// budget the reads left fail, and each block leaves its pages out as it does
// when the API is down. A business page already read stays listed.
const READS_BUDGET_MS = 40_000;

/**
 * MEH-4406 / MEH-2790 / MEH-4285 / MEH-1935: category, region, category x
 * region, holiday and diet pages. Listed ONLY when they clear their page's own
 * threshold: a listed URL that answers 404 or noindex is an indexing fault, a
 * missing one costs discovery time. So every failure leaves them out.
 *
 * MEH-4467: counted from the catalog the sitemap already read, by the rule the
 * pages use (lib/catalog-counts.js); it was ~65 reads of the server. A walk
 * cut in the middle counts less, so it leaves pages out, never in.
 * @param {any[] | null} catalog
 * @param {(url: string) => Promise<Response>} readInTime
 */
async function countedLandingPages(catalog, readInTime) {
  if (!catalog) return [];
  const counts = countCatalog(catalog);
  const diets = BACKED_DIET_PAGES.filter((page) => counts.diet(/** @type {any} */ (page.attribute)) >= DIET_PAGE_MIN).flatMap((page) =>
    localizeEntry(dietPagePath(page.slug), { priority: 0.8, changeFrequency: "weekly" }),
  );
  let categories;
  try {
    const res = await readInTime(`${API_URL}/categories`);
    categories = res.ok ? await res.json() : null;
  } catch {
    // API unavailable during build; serverFetch reported it unless the build deadline ran out
    return diets;
  }
  if (!Array.isArray(categories)) return diets;

  const regions = REGION_KEYS.filter((key) => counts.region(key) >= REGION_PAGE_MIN);
  const live = categories.filter((category) => counts.category(category.id) >= REGION_PAGE_MIN);
  const idBySlug = new Map(categories.map((category) => [category?.slug, category?.id]));
  const paths = [
    ...live.map((category) => categoryPagePath(category.slug)),
    ...regions.map((key) => regionOnlyPagePath(key)),
    ...live.flatMap((category) =>
      regions.filter((key) => counts.cell(category.id, key) >= REGION_PAGE_MIN).map((key) => regionPagePath(category.slug, key)),
    ),
    ...holidayPages()
      .filter((page) => counts.category(idBySlug.get(page.categorySlug)) >= HOLIDAY_PAGE_MIN)
      .map((page) => holidayPagePath(page.slug)),
  ];
  return [...diets, ...paths.flatMap((path) => localizeEntry(path, { priority: 0.7, changeFrequency: "weekly" }))];
}

// MEH-3987: with cacheComponents this file is prerendered only through a
// "use cache" function. One hour, as its reads asked for before.
export default async function sitemap() {
  return buildSitemap();
}

/**
 * On the live site a refresh that ran out of time is thrown away: Next keeps
 * serving the last full sitemap (or answers 500 when it has none, and Google
 * tries again). A build has no earlier one and must not fail over a slow API,
 * so it ships what it read, and the live site refreshes that a minute later
 * and not after the usual hour.
 * @param {AbortSignal} deadline
 */
function whenReadsWereLate(deadline) {
  if (!deadline.aborted) return;
  if (process.env.NEXT_PHASE !== "phase-production-build") {
    throw new Error("sitemap: the reads ran out of time; the last full one stays");
  }
  cacheLife({ revalidate: 60 });
}

async function buildSitemap() {
  "use cache";
  cacheLife("hours");
  // MEH-3638: no <lastmod>. Every entry used to carry the build time, so all
  // pages claimed the same change date and Google ignores a lastmod it finds
  // inaccurate. The public API exposes no real modification date yet; an
  // omitted lastmod is honest, a fake one trains Google to distrust the field.
  // `now` is still the clock for isGroupBuyLive below.
  const now = new Date();
  const deadline = AbortSignal.timeout(READS_BUDGET_MS);
  const readInTime = (url) => serverFetch(url, { signal: deadline });

  // MEH-3265: the fixed list lives in lib/sitemap-static.js so the
  // reachability guard reads the same array this file emits.
  const staticDefs = liveSitemapStaticPages().map(({ live: _live, ...def }) => def);
  // MEH-2369: /events, /experiences and /group-buys used to sit in staticDefs
  // unconditionally — three empty pages offered to Google daily while
  // production had zero of each. They join only when the hub is KNOWN to list
  // at least one item; an unknown count (API down at build) omits them, the
  // same fail-closed choice the diet pages below make.
  // MEH-3994: every published story (none yet; a draft is never offered).
  staticDefs.push(...storySitemapPages());
  // MEH-4619: one /join page per food type (lib/join-types.js). MEH-4735: only
  // the types whose page is indexable now; a noindex URL here is a GSC error.
  const joinTypeOffered = await Promise.all(JOIN_TYPES.map((t) => isJoinTypeIndexable(t, { signal: deadline })));
  staticDefs.push(...JOIN_TYPES.filter((_t, i) => joinTypeOffered[i]).map((t) => ({ path: joinTypePath(t.slug), priority: 0.5, changeFrequency: /** @type {const} */ ("monthly") })));
  const hubCounts = await getAllHubCounts({ signal: deadline });
  for (const [key, hub] of Object.entries(HUBS)) {
    if (hubBelongsInSitemap(hubCounts[key])) {
      staticDefs.push({ path: hub.path, priority: 0.8, changeFrequency: "daily" });
    }
  }
  const staticPages = staticDefs.flatMap(({ path, priority, changeFrequency }) =>
    localizeEntry(path, { priority, changeFrequency }),
  );

  // Producer pages — prefer slug URLs (SEO-friendly) when available.
  let producerPages = [];
  let catalog = null;
  // MEH-23 — also emit /producers?page=1..N so Google can walk the
  // paginated index. 24 per page mirrors the SSR route.
  let producerIndexPages = [];
  // MEH-1062 (SEO-03): recipe detail pages (published+approved), slug-based.
  let recipePages = [];
  try {
    const producers = await fetchAllProducers({ signal: deadline });
    catalog = producers;
    if (producers !== null) {
      producerPages = producers.flatMap((p) => {
        const path = producerPath(p);
        return sourceLanguageEntry(path, {
          priority: 0.9,
          changeFrequency: "weekly",
          // <lastmod> from the row's real edit time (ProducerListOut.updated_at),
          // never a guess: a business never edited carries none. Bing reads
          // lastmod to choose what to recrawl; a constant "now" would teach
          // it to ignore ours.
          ...knownLastModified(p.updated_at),
        });
      });

      const PER_PAGE = 24;
      const totalPages = Math.max(1, Math.ceil(producers.length / PER_PAGE));
      // MEH-0000: from page 2. Page 1 is "/producers", and it now lives in
      // SITEMAP_STATIC_PAGES so that a backend which is slow or down at build
      // time cannot drop the business index from the sitemap — this whole
      // block sits inside the fetch's success arm. Starting at 1 here would
      // emit the same URL twice.
      for (let p = 2; p <= totalPages; p++) {
        const path = `/producers?page=${p}`;
        producerIndexPages.push(
          ...localizeEntry(path, {
            priority: 0.8,
            changeFrequency: "daily",
          }),
        );
      }
    }
  } catch {
    // API not available during build — skip dynamic pages
  }

  // MEH-1062 (SEO-03): recipe detail URLs, all from one read (MEH-4467: it was
  // one per business). Additive: a miss leaves them out and drops nothing else.
  try {
    const res = await readInTime(`${API_URL}/recipes/public`);
    recipePages = (res.ok ? await res.json() : []).flatMap((recipe) =>
      sourceLanguageEntry(`/${recipe.producer_slug}/recipes/${recipe.id}`, { priority: 0.6, changeFrequency: "monthly" }),
    );
  } catch {
    // API unavailable during build: no recipe pages; serverFetch reported it unless the build deadline ran out
  }

  const countedPages = await countedLandingPages(catalog, readInTime);

  // Event detail pages — only future events
  let eventPages = [];
  try {
    const res = await readInTime(`${API_URL}/events`);
    if (res.ok) {
      const events = await res.json();
      eventPages = events.flatMap((e) =>
        sourceLanguageEntry(`/events/${e.id}`, {
          priority: 0.7,
          changeFrequency: "weekly",
        }),
      );
    }
  } catch { /* API unavailable during build: no event pages; serverFetch reported it unless the build deadline ran out */ }

  // MEH-2461: organizer pages are public (approved organizers only, via
  // GET /organizers) — listed under /organizers, never under /producers.
  let organizerPages = [];
  try {
    const res = await readInTime(`${API_URL}/organizers`);
    if (res.ok) {
      const organizers = await res.json();
      organizerPages = organizers.flatMap((o) =>
        sourceLanguageEntry(`/organizers/${o.slug}`, {
          priority: 0.6,
          changeFrequency: "weekly",
        }),
      );
    }
  } catch {
    // API unavailable during build — skip organizer pages.
  }

  // MEH-2478: experience detail pages. GET /experiences is the hub's own feed
  // and already returns only approved, upcoming, not-cancelled experiences of
  // an approved business (offer_supply.py listed_experiences_query), so every id
  // it returns is listable — pending/hidden/past never reach this list.
  let experiencePages = [];
  try {
    const res = await readInTime(`${API_URL}/experiences`);
    if (res.ok) {
      const experiences = await res.json();
      experiencePages = (Array.isArray(experiences) ? experiences : [])
        .filter((x) => x?.id)
        .flatMap((x) =>
          sourceLanguageEntry(`/experiences/${x.id}`, {
            priority: 0.7,
            changeFrequency: "weekly",
          }),
        );
    }
  } catch {
    // API unavailable during build — skip experience pages.
  }

  // MEH-2478: group-buy detail pages. GET /group-buys returns status=open, and
  // an open group buy past its deadline stays open until the daily expiry job
  // (MEH-3287) closes it, so expired ones are dropped here by the same rule
  // the page's Offer availability uses.
  let groupBuyPages = [];
  try {
    const res = await readInTime(`${API_URL}/group-buys`);
    if (res.ok) {
      const groupBuys = await res.json();
      groupBuyPages = (Array.isArray(groupBuys) ? groupBuys : [])
        .filter((g) => g?.id && isGroupBuyLive(g, now))
        .flatMap((g) =>
          sourceLanguageEntry(`/group-buys/${g.id}`, {
            priority: 0.6,
            changeFrequency: "daily",
          }),
        );
    }
  } catch {
    // API unavailable during build — skip group-buy pages.
  }

  whenReadsWereLate(deadline);

  return [
    ...staticPages,
    ...producerIndexPages,
    ...countedPages,
    ...producerPages,
    ...recipePages,
    ...eventPages,
    ...organizerPages,
    ...experiencePages,
    ...groupBuyPages,
  ];
}
