// @ts-check
/**
 * Module:   page (home)
 * Purpose:  Server shell for the homepage — fetches the first-paint producer
 *           feed + categories on the server so the first HTML byte already
 *           carries producer cards, then hands them to HomeClient.
 * Touches:  GET /producers (the feed, in season, Friday delivery), GET
 *           /friday-mode (the admin's override, MEH-3455) and GET
 *           /categories via serverFetch (HOME_CACHE: ten minutes, and at once
 *           when a business saves, MEH-4825).
 *           MEH-3080: the feed reaches the browser cut to the page budget
 *           (lib/home-feed-budget.js), with its total beside it.
 * Does NOT: own any interactivity — geo, chips, friday strip,
 *           recently-viewed and every effect live in home/HomeClient.jsx.
 * Related:  app/[locale]/home/HomeClient.jsx (the moved client body),
 *           lib/use-home-page.js (accepts the initialData below),
 *           app/[locale]/producers/page.jsx:23 (the serverFetch pattern reused).
 * History:  MEH-1832 chunk 1 (creation — split out of the client page).
 */
import { cacheLife, cacheTag } from "next/cache";
import HomeClient from "@/app/[locale]/home/HomeClient";
import { serverFetch } from "@/lib/server-fetch";
import { fetchRatingSortEnabled } from "@/lib/rating-sort-source";
import { DELIVERY_DAYS } from "@/lib/delivery-days";
import { slimCardList } from "@/lib/delivery-fee";
import { catalogLengthComplete } from "@/lib/catalog-complete";
import { isRatingSortEnabled } from "@/lib/rating-gate";
import { catalogChipGate } from "@/lib/catalog-chip-gate";
import { API_URL } from "@/lib/env";
import { fetchWhatsOnSeed } from "@/lib/whats-on-ssr";
import { fetchHolidayShelfSeed } from "@/lib/holiday-shelf-ssr";
import { buildHomeJsonLd, serializeJsonLd } from "@/lib/seo";
import { buildAlternates, urlForLocalePath } from "@/lib/i18n-seo";
import RouteMessagesProvider from "@/components/i18n/RouteMessagesProvider";
import { routeMessages } from "@/lib/client-messages";
import { HOME_FILTER_GATE_SCRIPT } from "@/lib/home-filter-gate-inline";
import { FRIDAY_OVERRIDE_SCRIPT } from "@/lib/friday-mode";
import { getTranslations } from "next-intl/server";
import { preloadHeroImage } from "@/lib/home-hero-image";
import { siteTopCategoryList } from "@/lib/top-categories"; // MEH-4459
import { budgetHomeFeed } from "@/lib/home-feed-budget"; // MEH-3080
import { selectFeaturedProducer } from "@/lib/featured-producer"; // MEH-4406
import { withFeaturedProducts } from "@/lib/featured-products-ssr";
import { HOME_CACHE, HOME_LIFE, HOME_RETRY_LIFE, PRODUCERS_TAG } from "@/lib/producer-cache"; // MEH-4825

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-4459: the home description names the categories with the most
// businesses now, so it follows the catalog (Sapir 08/12). No answer → the
// layout's line. MEH-4605: the home page owns its canonical and og:url; the
// layout sets neither, so they cannot leak to pages that forgot their own.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  // MEH-4467: independent reads, started together.
  const [own, types, t] = await Promise.all([
    homeUrlMetadata(locale),
    siteTopCategoryList(locale),
    getTranslations({ locale, namespace: "seo.site" }),
  ]);
  if (!types) return own;
  return { ...own, description: t("description_types", { types }) };
}

// The layout's openGraph object minus url is what a page inherits, and a page
// that sets `openGraph` replaces it whole, so the home page rebuilds it from
// the layout's own metadata and adds only the url.
async function homeOpenGraph(locale) {
  const { generateMetadata: layoutMetadata } = await import("@/app/[locale]/layout");
  const base = await layoutMetadata({ params: Promise.resolve({ locale }) });
  return { ...base.openGraph, url: urlForLocalePath("/", locale) };
}

async function homeUrlMetadata(locale) {
  return { alternates: buildAlternates("/", locale), openGraph: await homeOpenGraph(locale) };
}

// MEH-2878: only he and en render here. Any other first segment (a scanner's
// dotted path like /wp-login.php, which skips the middleware) gets a 404 from
// the locale layout (app/[locale]/layout.js; `dynamicParams` is not supported
// under cacheComponents, MEH-3987). That 404 is kept for 60 s per path.

// MEH-1832: the server fetches the SAME feed the client used to: the whole
// unfiltered GET /producers. MEH-3080 keeps the fetch whole and cuts what goes
// to the BROWSER: budgetHomeFeed (lib/home-feed-budget.js) sends the first
// HOME_SSR_PRODUCER_BUDGET rows (the grid's cap, so every card home can show is
// in the page) and, read off the whole answer, the total, the «היכרות» business
// and the categories that have businesses.
//
// Why the fetch stays whole: the 8-row fetch MEH-1832 shipped first made
// `hasMore = visibleCount < producers.length` permanently false and the «show
// more» button vanished, and `selectFeaturedProducer` chose from 8 rows. Both
// read the TOTAL and the server's featured pick now, and the chip gate below
// still counts the whole catalog, so a short list cannot hide either again
// (__tests__/HomeSsrFeedNotTruncated.test.jsx, HomeFeedBudget.test.jsx).

/**
 * Both fetches fail soft to `null`, which is the signal use-home-page reads as
 * "no server data — fetch it yourself". A backend blip therefore degrades to
 * exactly today's client-fetched behaviour rather than an error page.
 */
async function fetchFirstPaint() {
  // MEH-4825: one cache scope for every read, kept ten minutes and dropped when
  // a business saves. Outside "use cache" one failed read turned the page into
  // a shell that is rendered on each visit, and it stayed so after the backend
  // was back, until the next save (measured 25/12). The scope also allows the
  // clock reads: the week's «היכרות» pick (MEH-4406) and which holiday is up.
  "use cache";
  cacheLife(HOME_LIFE);
  cacheTag(PRODUCERS_TAG);
  // MEH-4063: X-Total-Count per path, so the chip gate knows whether the
  // catalog it counted is the whole one (the browser's snapshot reads the
  // same header).
  /** @type {Record<string, number>} */
  const totals = {};
  const get = async (path) => {
    try {
      const res = await serverFetch(`${API_URL}${path}`, HOME_CACHE);
      if (!res.ok) return null;
      totals[path] = Number(res.headers.get("x-total-count"));
      const json = await res.json();
      return Array.isArray(json) ? json : null;
    } catch {
      // serverFetch reported a failed read; null means the browser reads this list after load
      return null;
    }
  };
  // MEH-1287 chunk B: a THIRD request, not a client-side filter over the feed
  // above. `in_season_until` is the editor's private mark and is deliberately
  // absent from the public producer shape (chunk A's guard asserts it by name),
  // so the reader's page has no way to compute this set — only to ask for it.
  // `?in_season=true` answers against the Israel calendar day server-side,
  // which also means an expired mark disappears without the page reloading a
  // stale boolean.
  // MEH-3860: the Friday strip's nationwide list (the same query the strip
  // sends with no city), so Friday mode paints its cards, or no slot when
  // nobody delivers on Friday, from the first HTML.
  // MEH-4063: the trust band's numbers. An object, not a list, so it has its
  // own reader; null means "ask from the browser", as before.
  const getStats = async () => {
    try {
      const res = await serverFetch(`${API_URL}/stats`, HOME_CACHE);
      if (!res.ok) return null;
      const json = await res.json();
      return json && typeof json === "object" && !Array.isArray(json) ? json : null;
    } catch {
      // serverFetch reported a failed read; null means the browser reads the stats after load
      return null;
    }
  };
  // MEH-3455: the admin's Friday-mode switch, for every visitor. Off when the
  // read fails: the clock window still works without it.
  const getFridayOverride = async () => {
    try {
      const res = await serverFetch(`${API_URL}/friday-mode`, HOME_CACHE);
      if (!res.ok) return false;
      const json = await res.json();
      return json?.override === true;
    } catch {
      // serverFetch reported a failed read; off means the clock alone decides
      return false;
    }
  };
  // MEH-4467: the catalog is read once. The holiday shelf and the rating gate
  // take their answer from it, not from a second and a third list beside it:
  // the server builds lists one at a time, so each one more delays them all.
  const catalogRead = get("/producers");
  const categoriesRead = get("/categories");
  const isWhole = (rows) => Array.isArray(rows) && catalogLengthComplete(rows.length, totals["/producers"]);
  const sharedReads = Promise.all([catalogRead, categoriesRead]).then(([catalog, categoryRows]) => ({
    catalog, categories: categoryRows, whole: isWhole(catalog),
  }));
  const [producers, categories, inSeason, friday, stats, whatsOn, holidayShelf, seasonalRecipes, fridayOverride, ratingEnabled] = await Promise.all([
    catalogRead,
    categoriesRead,
    get("/producers?in_season=true"),
    get(`/producers?delivery_day=${encodeURIComponent(DELIVERY_DAYS[5])}&page_size=12`),
    getStats(),
    // MEH-4110: the «מה קורה» strip's lists, so it is in the first HTML.
    fetchWhatsOnSeed(),
    // 05/12 (MEH-4110 pattern): the holiday shelf's businesses, so it is in the first HTML
    // and never pushes «מה קורה» down after the page painted.
    fetchHolidayShelfSeed(sharedReads),
    // MEH-4447: «מתכונים מהעונה», in the first HTML like the strip above it.
    get("/recipes/in-season"),
    getFridayOverride(),
    // MEH-4821: whether «מיון» above the list offers the rating.
    catalogRead.then((rows) => (isWhole(rows) ? isRatingSortEnabled(rows) : rows && fetchRatingSortEnabled(HOME_CACHE))),
  ]);
  // MEH-3891: the cards need only the distinct delivery fees, not every city
  // (one business with 191 cities put this page over the byte budget).
  const cards = slimCardList(producers);
  const feed = budgetHomeFeed(cards, totals["/producers"]);
  // The band's products come with the page: read later, a business without
  // product photos closed the row's place and moved the page under the reader.
  const featured = await withFeaturedProducts(
    selectFeaturedProducer(Array.isArray(cards) ? cards : [], new Date()),
  );
  // A page with a hole in it (the browser fills it) is built again in a minute;
  // cacheLife keeps the shortest clock. The holiday shelf shortens it itself.
  const reads = [producers, categories, inSeason, friday, stats, seasonalRecipes, ratingEnabled, ...Object.values(whatsOn ?? {})];
  if (reads.includes(null) || (featured && !featured.products)) cacheLife(HOME_RETRY_LIFE);
  return {
    // MEH-3080: at most HOME_SSR_PRODUCER_BUDGET rows reach the browser.
    producers: feed.producers,
    producersTotal: feed.total,
    featured,
    catalogWhole: feed.whole,
    categoryIds: feed.categoryIds,
    categories,
    inSeason: slimCardList(inSeason),
    seasonalRecipes,
    ratingEnabled,
    friday: slimCardList(friday),
    fridayOverride,
    stats,
    whatsOn,
    holidayShelf: holidayShelf ? { ...holidayShelf, rows: slimCardList(holidayShelf.rows) } : null,
    // MEH-4063: which count-gated filter chips exist, from the same unfiltered
    // GET /producers the browser's catalog snapshot reads.
    // MEH-4400: over the rows the browser's schema keeps, as the snapshot counts.
    chipGate: catalogChipGate(producers, totals["/producers"]),
  };
}

export default async function HomePage({ params }) {
  const { locale } = await params;
  preloadHeroImage(locale);
  const {
    producers, producersTotal, featured, catalogWhole, categoryIds,
    categories, inSeason, friday, stats, chipGate, whatsOn, holidayShelf, seasonalRecipes,
    fridayOverride, ratingEnabled,
  } = await fetchFirstPaint();

  return (
    <>
      {/* MEH-804: homepage Organization + WebSite JSON-LD (no SearchAction
          since MEH-3638 — lib/seo.js buildHomeJsonLd).
          MEH-1832: moved here from the client body. It was already emitted in
          the server HTML (a "use client" component is still server-rendered on
          first request), so this is a relocation to its proper owner, not a
          new capability — measured before the move: 1 ld+json block present. */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(buildHomeJsonLd(locale)) }}
      />
      {/* MEH-3887: before the grid is parsed, flag a filtered URL so the
          default list is not drawn and then swapped (lib/home-filter-gate-inline.js). */}
      <script dangerouslySetInnerHTML={{ __html: HOME_FILTER_GATE_SCRIPT }} />
      {/* MEH-3455: the admin turned Friday mode on for everyone; set before
          the hero and the strip's slot are parsed (lib/friday-mode.js). */}
      {fridayOverride && <script dangerouslySetInnerHTML={{ __html: FRIDAY_OVERRIDE_SCRIPT }} />}
      {/* MEH-4088: the home page's own message namespaces (lib/client-messages.js). */}
      <RouteMessagesProvider pick={routeMessages("/")}>
        <HomeClient
          locale={locale}
          initialProducers={producers}
          initialProducersTotal={producersTotal}
          initialFeatured={featured}
          initialCatalogWhole={catalogWhole}
          initialCategoryIds={categoryIds}
          ratingEnabled={ratingEnabled}
          initialCategories={categories}
          initialInSeason={inSeason}
          initialSeasonalRecipes={seasonalRecipes}
          initialFriday={friday}
          initialStats={stats}
          initialChipGate={chipGate}
          initialWhatsOn={whatsOn}
          initialHolidayShelf={holidayShelf}
        />
      </RouteMessagesProvider>
    </>
  );
}
