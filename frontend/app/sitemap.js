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
  regionCities,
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

// The recipes fan-out calls a 120/minute endpoint from one IP. 10 in flight
// keeps a full 2,000-business walk comfortably under it.
const RECIPE_FAN_OUT_LIMIT = 10;

// One clock for all the reads below. Each has its own 8 s limit, but they run one
// after another, so a slow API added up past the ~54 s Next gives a "use cache"
// function, and the whole build failed on /sitemap.xml (28/12/2026). Past the
// budget the reads left fail, and each block leaves its pages out as it does
// when the API is down. A business page already read stays listed.
const READS_BUDGET_MS = 40_000;

/**
 * Run `task` over `items` with at most `limit` promises in flight, preserving
 * input order in the result.
 *
 * Order matters here: the caller zips the results back against `slugged` by
 * position, so a completion-ordered result would attach each business's
 * recipes to a different business.
 */
async function mapWithConcurrency(items, { limit, task }) {
  const queue = items.map((item, index) => ({ item, index }));
  const byIndex = new Map();
  const worker = async () => {
    for (let job = queue.shift(); job !== undefined; job = queue.shift()) {
      byIndex.set(job.index, await task(job.item));
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, () => worker()),
  );
  // Rebuilt from `items`, so the result is in INPUT order rather than
  // completion order, with no sort and no indexed array write.
  return items.map((_item, index) => byIndex.get(index));
}

/**
 * MEH-4285: holiday pages (/producers/holiday/<slug>). Listed ONLY when the
 * holiday's category clears HOLIDAY_PAGE_MIN — below it the page is noindex,
 * and a noindex URL in the sitemap is a GSC error (the MEH-803 rule). Counts
 * come from the same /categories + /producers?category= reads the page uses.
 * Fails OPEN (pages omitted) on any error, like the diet block.
 */
async function holidaySitemapPages(readInTime) {
  try {
    const catRes = await readInTime(`${API_URL}/categories`);
    if (!catRes.ok) return [];
    const cats = await catRes.json();
    const idBySlug = new Map((Array.isArray(cats) ? cats : []).map((c) => [c?.slug, c?.id]));
    const pages = holidayPages();
    const counts = await Promise.all(
      pages.map((p) => {
        const id = idBySlug.get(p.categorySlug);
        if (!id) return 0;
        return readInTime(`${API_URL}/producers?category=${encodeURIComponent(id)}&limit=1&offset=0`)
          .then((r) => (r.ok ? Number(r.headers.get("x-total-count") || 0) : 0))
          .catch(() => /* 0: the page is left out of the sitemap; serverFetch reported a failure that was not the build deadline */ 0);
      }),
    );
    return pages.flatMap((p, i) =>
      counts[i] >= HOLIDAY_PAGE_MIN
        ? localizeEntry(holidayPagePath(p.slug), { priority: 0.7, changeFrequency: "weekly" })
        : [],
    );
  } catch {
    return []; // API unavailable during build — skip the holiday pages.
  }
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
  // MEH-23 — also emit /producers?page=1..N so Google can walk the
  // paginated index. 24 per page mirrors the SSR route.
  let producerIndexPages = [];
  // MEH-1062 (SEO-03): recipe detail pages (published+approved), slug-based.
  let recipePages = [];
  try {
    const producers = await fetchAllProducers({ signal: deadline });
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

      // MEH-1062 (SEO-03): recipe detail URLs. Recipes are per-producer
      // (GET /producers/{slug}/recipes — published+approved only), so fan out
      // concurrently over slugged producers; each fetch fails open (recipes
      // are additive — a miss must never drop the producer/event sitemap).
      // MEH-2787: bounded at RECIPE_FAN_OUT_LIMIT. The bare `Promise.all`
      // this replaces fired one request per slugged business in a single
      // burst, from the build server's single IP, against an endpoint limited
      // to 120/minute (backend/app/routers/producer_recipes.py:358). Under
      // 120 businesses that was invisible; at the 2,000 ceiling the loop
      // above now reaches it would have been ~17× the limit, and because each
      // fetch fails open (an empty list on any error) the overflow would return 429
      // and silently drop recipe URLs — the same shape of silent loss this
      // ticket exists to fix, reintroduced one line below the fix.
      const slugged = producers.filter((p) => p.slug);
      const recipeLists = await mapWithConcurrency(slugged, {
        limit: RECIPE_FAN_OUT_LIMIT,
        task: (producer) =>
          readInTime(`${API_URL}/producers/${encodeURIComponent(producer.slug)}/recipes`)
            .then((response) => (response.ok ? response.json() : []))
            .catch(() => /* no recipe URLs for this business; serverFetch reported a failure that was not the build deadline */ []),
      });
      recipePages = slugged.flatMap((p, i) =>
        (recipeLists[i] || []).flatMap((recipe) =>
          sourceLanguageEntry(`/${p.slug}/recipes/${recipe.id}`, {
            priority: 0.6,
            changeFrequency: "monthly",
          }),
        ),
      );
    }
  } catch {
    // API not available during build — skip dynamic pages
  }

  // MEH-1935: diet landing pages (/producers/diet/[dietSlug]). Emitted ONLY for
  // slugs that clear DIET_PAGE_MIN — the route returns a real 404 below the
  // threshold, and listing a URL that 404s is a GSC error, the mirror of the
  // MEH-803 noindex rule above. The count comes from the SAME filtered endpoint
  // the page itself gates on, so sitemap and route cannot disagree.
  //
  // Fails OPEN (pages omitted) on any error: an absent sitemap entry costs
  // discovery latency, whereas a listed-but-404 URL is an indexing fault.
  let dietPages = [];
  try {
    const counts = await Promise.all(
      BACKED_DIET_PAGES.map((p) =>
        readInTime(`${API_URL}/producers?${p.filterParam}=true&limit=1&offset=0`)
          .then((r) => (r.ok ? Number(r.headers.get("x-total-count") || 0) : 0))
          .catch(() => /* 0: the diet page is left out of the sitemap; serverFetch reported a failure that was not the build deadline */ 0),
      ),
    );
    dietPages = BACKED_DIET_PAGES.flatMap((p, i) =>
      counts[i] >= DIET_PAGE_MIN
        ? localizeEntry(dietPagePath(p.slug), {
            priority: 0.8,
            changeFrequency: "weekly",
          })
        : [],
    );
  } catch {
    // API unavailable during build — skip the diet pages.
  }

  // MEH-2790: category x region landing pages. Emitted ONLY for cells that
  // clear REGION_PAGE_MIN, read from the SAME filtered endpoint the route
  // gates on, so the sitemap and the route cannot disagree about which cells
  // exist. Fails OPEN (cells omitted) like the diet block above.
  //
  // PRUNING, AND WHY NOT THE WAY THE TICKET DESCRIBES IT.
  // 18 categories x 7 regions is 126 cell counts, against an endpoint limited
  // to 120/minute — so something must prune first. MEH-2790 prescribes one
  // call to GET /producers/cities, bucketed by region, as an upper bound.
  // Measured, that is NOT an upper bound: /producers/cities groups by
  // `Producer.city` (producers.py), while `?cities=` matches
  // `_located_in_city_condition` — the business's own city OR any of its
  // LOCATION ROWS. A business registered in Tel Aviv with a market stall in
  // Haifa is counted by the filter and invisible to /producers/cities, so
  // pruning on it can hide a cell that genuinely passes the gate: a page that
  // should exist would 404 and never reach the sitemap. Silent, and exactly
  // the class MEH-2787 just fixed one file over.
  //
  // So the prune uses the SAME endpoint instead, which makes it exact rather
  // than an approximation: one `limit=1` count per category (18) and per
  // region (7). A cell cannot beat the threshold if either of its axes is
  // under it globally, so only surviving pairs are counted individually —
  // 25 calls plus the survivors, instead of 126.
  let regionPages = [];
  let landingPages = [];
  try {
    const cellTotal = async (categoryId, regionKey) => {
      const cities = regionCities(regionKey)
        .map((city) => `cities=${encodeURIComponent(city)}`)
        .join("&");
      const query = [
        categoryId ? `category=${encodeURIComponent(categoryId)}` : null,
        cities || null,
        "limit=1&offset=0",
      ]
        .filter(Boolean)
        .join("&");
      const res = await readInTime(`${API_URL}/producers?${query}`);
      if (!res.ok) return 0;
      const raw = res.headers.get("x-total-count");
      const total = Number(raw);
      return raw !== null && Number.isFinite(total) ? total : 0;
    };

    const catRes = await readInTime(`${API_URL}/categories`);
    const categories = catRes.ok ? await catRes.json() : [];
    if (Array.isArray(categories) && categories.length > 0) {
      const [regionTotals, categoryTotals] = await Promise.all([
        mapWithConcurrency(REGION_KEYS, {
          limit: RECIPE_FAN_OUT_LIMIT,
          task: (regionKey) => cellTotal(null, regionKey),
        }),
        mapWithConcurrency(categories, {
          limit: RECIPE_FAN_OUT_LIMIT,
          task: (category) => cellTotal(category.id, null),
        }),
      ]);
      const liveRegions = REGION_KEYS.filter((_key, i) => regionTotals[i] >= REGION_PAGE_MIN);
      const liveCategories = categories.filter(
        (_cat, i) => categoryTotals[i] >= REGION_PAGE_MIN,
      );

      // MEH-4406: the axis totals above ARE the gates of the category page
      // (whole country) and the region page (located in it) — same endpoint,
      // same filter, same threshold as those routes — so they are emitted
      // from these counts with no extra call.
      landingPages = [
        ...liveCategories.flatMap((category) =>
          localizeEntry(categoryPagePath(category.slug), { priority: 0.7, changeFrequency: "weekly" }),
        ),
        ...liveRegions.flatMap((regionKey) =>
          localizeEntry(regionOnlyPagePath(regionKey), { priority: 0.7, changeFrequency: "weekly" }),
        ),
      ];

      const cells = liveCategories.flatMap((category) =>
        liveRegions.map((regionKey) => ({ category, regionKey })),
      );
      const totals = await mapWithConcurrency(cells, {
        limit: RECIPE_FAN_OUT_LIMIT,
        task: (cell) => cellTotal(cell.category.id, cell.regionKey),
      });
      regionPages = cells.flatMap((cell, i) =>
        totals[i] >= REGION_PAGE_MIN
          ? localizeEntry(regionPagePath(cell.category.slug, cell.regionKey), {
              priority: 0.7,
              changeFrequency: "weekly",
            })
          : [],
      );
    }
  } catch {
    // API unavailable during build — skip the region pages, like the diet block.
  }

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

  const holidayUrls = await holidaySitemapPages(readInTime);

  whenReadsWereLate(deadline);

  return [
    ...staticPages,
    ...producerIndexPages,
    ...dietPages,
    ...holidayUrls,
    ...regionPages,
    ...landingPages,
    ...producerPages,
    ...recipePages,
    ...eventPages,
    ...organizerPages,
    ...experiencePages,
    ...groupBuyPages,
  ];
}
