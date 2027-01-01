// @ts-check
/**
 * Module:   producers-holiday-landing
 * Purpose:  /producers/holiday/[holidaySlug] — one page per holiday
 *           (MEH-4285), up all year at the same URL so Google can rank it
 *           before the season: breadcrumb → H1 → intro with the next date →
 *           SSR'd grid of the holiday's category (or an empty state) → link
 *           to the full list. Thin (< HOLIDAY_PAGE_MIN) → noindex.
 * Touches:  nothing — read-only against GET /categories and GET /producers.
 * Does NOT: own the slugs or the threshold (lib/holiday-pages.js), the dates,
 *           icons or categories (lib/holidays.js), or the homepage shelf
 *           (app/[locale]/home/HomeHolidayShelf.jsx, which also fills from
 *           free text; this page lists the category only, so its grid and its
 *           H1 never disagree).
 * Related:  app/[locale]/producers/diet/[dietSlug]/page.js — the template,
 *           including MEH-1754 (a transport failure throws, it never reads
 *           as "no businesses") and MEH-1045 (notFound() in generateMetadata).
 *           middleware.js mints the 404 status for an unknown slug.
 * History:  MEH-4285 (creation, 04/12/2026).
 */
import { fetchRatingSortEnabled } from "@/lib/rating-sort-source";
import LandingSort from "@/components/landing/LandingSort";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import BusinessListHeading from "@/components/BusinessListHeading";
import BusinessCardGrid from "@/components/BusinessCardGrid";
import BusinessListBar from "@/components/BusinessListBar";
import LandingCityButton from "@/components/landing/LandingCityButton";
import ProducerCard from "@/components/ProducerCard";
import Breadcrumb from "@/components/Breadcrumb";
import BackLink from "@/components/ui/BackLink";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch"; // MEH-977: timeout + transient-retry
import { urlForLocalePath } from "@/lib/i18n-seo";
import { buildDietPageJsonLd, serializeJsonLd } from "@/lib/seo";
import { producerPath } from "@/lib/producer-path";
import { formatDate } from "@/lib/format-date";
import { israelToday } from "@/lib/israel-date";
import HolidayOffers, { loadHolidayOffers } from "./HolidayOffers";
import { holidayOrderByLine, loadHolidayOrderBy } from "@/lib/holiday-order-by"; // MEH-4870
import { landingMetadata } from "@/lib/landing-listing";
import { HOLIDAY_PAGE_MIN, getHolidayPage, holidayPagePath, nextHolidayDay } from "@/lib/holiday-pages";
import { addDays } from "@/lib/order-date";
import { holidayEveDays } from "@/lib/holidays";
import { categoryHref } from "@/lib/region-pages";
import PageTitle from "@/components/ui/PageTitle";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";

// Same opt-out as the diet and region pages (Cache Components adoption).
export const instant = false;

const PER_PAGE = LISTING_PAGE_SIZE;

/**
 * @param {string} what
 * @param {Response} res
 */
function listingError(what, res) {
  /** @type {Error & { status?: number }} */
  const err = new Error(`holiday page: ${what} failed: ${res.status} ${res.statusText}`);
  err.status = res.ok ? 502 : res.status;
  return err;
}

/**
 * MEH-1754, as on the diet page: only an ANSWER may read as "no businesses"
 * (the category is not in /categories, or X-Total-Count says 0). Any transport
 * failure, or a missing X-Total-Count, THROWS (5xx, "try later") — an empty
 * state shown for a backend wobble would be a noindex page by mistake.
 * @param {string} categorySlug
 */
async function fetchHolidayProducers(categorySlug) {
  const catRes = await serverFetch(`${API_URL}/categories`, { next: { revalidate: 300 } });
  if (!catRes.ok) throw listingError("categories", catRes);
  const cats = await catRes.json();
  const category = (Array.isArray(cats) ? cats : []).find((c) => c?.slug === categorySlug);
  if (!category) return { category: null, items: [], total: 0 }; // answered: no such category
  const url = `${API_URL}/producers?category=${encodeURIComponent(category.id)}&limit=${PER_PAGE}&offset=0`;
  const res = await serverFetch(url, { next: { revalidate: 60 } });
  if (!res.ok) throw listingError("listing", res);
  const rawTotal = res.headers.get("x-total-count");
  const total = Number(rawTotal);
  if (rawTotal === null || !Number.isFinite(total)) throw listingError("X-Total-Count", res);
  const items = await res.json();
  return { category, items: Array.isArray(items) ? items : [], total };
}

/**
 * Null only for an unknown slug (no fetch). A known holiday always resolves,
 * with however many businesses its category has.
 * @param {string} slug
 */
async function resolveHolidayPage(slug) {
  const entry = getHolidayPage(slug);
  if (!entry) return null;
  const listing = await fetchHolidayProducers(entry.categorySlug);
  return { entry, ...listing };
}

/**
 * The words of one holiday page, from `holidays.<key>` (the shelf's own words)
 * and `holiday_pages`.
 * @param {string} key @param {string} locale
 */
async function pageWords(key, locale) {
  const [tH, tP, tType] = await Promise.all([
    getTranslations({ locale, namespace: "holidays" }),
    getTranslations({ locale, namespace: "holiday_pages" }),
    getTranslations({ locale, namespace: "home.whats_on.type" }),
  ]);
  const name = tH(`${key}.name`);
  const heading = tH.has(`${key}.shelf_heading`) ? tH(`${key}.shelf_heading`) : name;
  return { tH, tP, tType, name, heading, tagline: tH(`${key}.tagline`) };
}

export async function generateMetadata({ params }) {
  const { holidaySlug, locale } = await params;
  // MEH-1045: notFound() here, before streaming, is what makes it a real 404.
  const resolved = await resolveHolidayPage(holidaySlug);
  if (!resolved) notFound();
  const { tP, name, heading, tagline } = await pageWords(resolved.entry.key, locale);
  // MEH-4459: the tagline alone was 28–53 characters.
  const description = tP("meta_description", { tagline: tagline.replace(/\.$/, ""), name });
  const path = holidayPagePath(resolved.entry.slug);
  // «ט״ו בשבט: פירות לט״ו בשבט» would say the name twice.
  const title = heading.includes(name) ? heading : tP("meta_title", { name, heading });
  return {
    ...landingMetadata({ title, description, path, locale }),
    // A thin page stays out of Google (MEH-1935) but keeps passing its links.
    ...(resolved.total < HOLIDAY_PAGE_MIN ? { robots: { index: false, follow: true } } : {}),
  };
}

/** The eve is the day the food has to be home by, so the line names it. A
 *  holiday with no eve (ט״ו בשבט) gives its own date. The year is said only
 *  when the holiday is most of a year away. (Sapir 31/12/2026) */
function holidayDateLine(key, day, today, locale, tP, name) {
  const eve = holidayEveDays(key);
  const shown = addDays(day, -eve);
  if (eve > 0 && shown < today) return ""; // the holiday is here: its eve is past
  const date = formatDate(shown, locale, shown > addDays(today, 300) ? "longYear" : "long");
  return eve > 0 ? tP("eve_line", { name, date }) : date;
}

export default async function HolidayLandingPage({ params }) {
  const { holidaySlug, locale } = await params;
  setRequestLocale(locale);
  const resolved = await resolveHolidayPage(holidaySlug);
  if (!resolved) notFound();
  const { entry, items, total, category } = resolved;
  const { tH, tP, tType, name, heading, tagline } = await pageWords(entry.key, locale);
  const tCell = await getTranslations({ locale, namespace: "region_pages" });
  const tSeason = await getTranslations({ locale, namespace: "home.seasonal" }); // MEH-4406
  // The holiday's next occurrence, from the Israel day of the request (this
  // year's while it is still on). Read after every 404 decision: a clock read
  // under cacheComponents needs connection(), and connection() before
  // notFound() turns the 404 into a 200 (app/[locale]/layout.js).
  await connection();
  const today = israelToday();
  const day = nextHolidayDay(entry.key, today);
  // Events and group buys around the holiday; [] when none or the read fails.
  // MEH-4870: when each business stops taking orders for it; {} on a failed read.
  const [offers, orderBy] = day
    ? await Promise.all([loadHolidayOffers(day, today), loadHolidayOrderBy(items, day)])
    : [[], {}];
  const ratingEnabled = await fetchRatingSortEnabled();
  const dateLine = day ? holidayDateLine(entry.key, day, today, locale, tP, name) : "";
  const path = holidayPagePath(entry.slug);
  // MEH-4605: the category page when it exists AND shows them all (it lists
  // one page of PER_PAGE, no pagination — the same first page as this grid);
  // past that, «to all of them» must reach all of them: the filtered list.
  // `total` is the same national count the category page gates on.
  const listHref = category ? categoryHref(category, total <= PER_PAGE ? total : null) : null;

  // The diet page's ItemList + BreadcrumbList builder: label, url, intro and
  // items are all it reads; no FAQ here, so no FAQPage entity is emitted.
  // No ItemList for an empty page (it is noindex anyway).
  const jsonLd = items.length === 0 ? null : buildDietPageJsonLd({
    label: heading,
    pageUrl: urlForLocalePath(path, locale),
    intro: tagline,
    faq: [],
    items: items.map((p) => ({ name: p.name, url: urlForLocalePath(producerPath(p), locale) })),
    locale,
    producersUrl: urlForLocalePath("/producers", locale),
    producersLabel: tP("breadcrumb_producers"),
  });

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 md:py-12" data-testid="holiday-page">
      {jsonLd && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      )}
      <Breadcrumb
        className="mb-4"
        items={[{ href: "/producers", label: tP("breadcrumb_producers") }, { label: heading }]}
      />
      <PageTitle kind="page">{heading}</PageTitle>
      <p className="mt-1 max-w-read text-base leading-relaxed text-fg-muted">{tagline}</p>
      {dateLine && <p className="mt-1 text-sm text-fg-muted" data-testid="holiday-date-line">{dateLine}</p>}

      <LandingCityButton filterQuery={category ? `category=${category.id}` : ""} />
      {items.length === 0 ? (
        <p className="mt-8 max-w-read text-base text-fg" data-testid="holiday-empty">
          {tP("empty", { name })}
        </p>
      ) : (
        <>
          <BusinessListBar mapHref={`/map?category=${category.id}`} noFloatingMap className="mt-4"
            sort={items.length > 1 && <LandingSort filterQuery={`category=${category.id}`} ratingEnabled={ratingEnabled} />}>
            <span className="text-sm text-fg-muted">{tCell("count_line", { count: total })}</span>
          </BusinessListBar>
          <BusinessListHeading />
          <BusinessCardGrid className="mt-3 md:mt-8">
            {items.map((p) => (
              <ProducerCard
                key={p.id}
                producer={p}
                referrer="holiday-landing"
                orderByLine={holidayOrderByLine(orderBy[p.id], locale, tP)}
              />
            ))}
          </BusinessCardGrid>
        </>
      )}

      {total > items.length && (
        <p className="mt-4 text-sm text-fg-muted" data-testid="holiday-truncation">
          {tP("showing", { shown: items.length, total })}
        </p>
      )}
      {listHref && items.length > 0 && (
        <p className="mt-4">
          <Link href={listHref} className="inline-flex items-center min-h-touch md:min-h-8 text-sm font-semibold text-primary underline underline-offset-4">
            {tH(`${entry.key}.cta`)}
          </Link>
        </p>
      )}
      <HolidayOffers rows={offers} name={name} locale={locale} t={tP} tType={tType} />
      {/* MEH-4406: every season and holiday, gathered on one page. */}
      <p className="mt-8">
        <Link href="/producers/season" className="inline-flex items-center min-h-touch md:min-h-8 text-sm font-semibold text-primary underline underline-offset-4">
          {tSeason("all_link")}
        </Link>
      </p>
      <p className="mt-6">
        <BackLink href="/producers" label={tP("back_to_hub")} />
      </p>
    </div>
  );
}
