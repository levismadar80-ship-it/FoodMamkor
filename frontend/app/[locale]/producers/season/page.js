// @ts-check
/**
 * Module:   producers-season-hub
 * Purpose:  /producers/season «מה בעונה עכשיו» (MEH-4406): one evergreen page
 *           that gathers the site's seasonal parts, so they are not four
 *           unrelated corners: the businesses in season now (the editor's mark
 *           or the category's calendar season, one rule in the backend), the
 *           recipes of those businesses, a row of businesses for the nearest
 *           holiday, every other holiday by its next date, and the owners'
 *           seasonal guide.
 * Touches:  nothing — read-only against GET /producers?in_season=true and
 *           GET /recipes/in-season, and lib/season-holiday-shelf.js.
 * Does NOT: decide who is in season (backend/app/services/cert_badges.py
 *           in_season_now_clause), own the holidays or their pages
 *           (lib/holidays.js, lib/holiday-pages.js), or draw the home page's
 *           seasonal section (app/[locale]/home/HomeHolidayShelf.jsx), which
 *           links here.
 * Related:  app/[locale]/producers/holiday/[holidaySlug]/page.js (the
 *           template: MEH-1754 transport failure throws, connection() before
 *           the clock).
 * History:  MEH-4406 (creation, 14/12/2026; the holiday's businesses, 29/12/2026).
 */
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { ArrowLeft, CaretLeft } from "@phosphor-icons/react/ssr";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import ProducerCard from "@/components/ProducerCard";
import { SEASON_BADGES } from "@/lib/badges";
import RecipeCard from "@/components/public/RecipeCard";
import Breadcrumb from "@/components/Breadcrumb";
import BackLink from "@/components/ui/BackLink";
import PageTitle from "@/components/ui/PageTitle";
import SectionHeading from "@/components/ui/SectionHeading";
import CardRail from "@/components/ui/CardRail";
import { API_URL } from "@/lib/env";
import { serverFetch } from "@/lib/server-fetch";
import { landingMetadata } from "@/lib/landing-listing";
import { formatDate } from "@/lib/format-date";
import { israelToday } from "@/lib/israel-date";
import { holidaysByNextDate } from "@/lib/holiday-pages";
import { fetchSeasonHolidayShelf } from "@/lib/season-holiday-shelf";
import { LISTING_PAGE_SIZE } from "@/lib/listing-page-size";
import MarkedText from "@/components/ui/MarkedText";

export const instant = false;

const SEASON_PAGE_PATH = "/producers/season";
const PER_PAGE = LISTING_PAGE_SIZE;
// A page number past this is junk in the URL, not a reader paging (honey in
// September is the biggest season, a few dozen businesses).
const MAX_PAGE = 50;
const GUIDE_PATH = "/about/for-businesses/guides/seasonal-calendar";

/** MEH-1754: only an answer may read as "none in season"; a fault throws. */
/** @param {number} page 1-based */
async function fetchInSeason(page) {
  const offset = (page - 1) * PER_PAGE;
  const res = await serverFetch(`${API_URL}/producers?in_season=true&limit=${PER_PAGE}&offset=${offset}`, {
    next: { revalidate: 300 },
  });
  const rawTotal = res.headers.get("x-total-count");
  const total = Number(rawTotal);
  if (!res.ok || rawTotal === null || !Number.isFinite(total)) {
    /** @type {Error & { status?: number }} */
    const err = new Error(`season page: listing failed: ${res.status}`);
    err.status = res.ok ? 502 : res.status;
    throw err;
  }
  const items = await res.json();
  return { items: Array.isArray(items) ? items : [], total };
}

/** The recipes block is a bonus: a failed read hides it, never the page. */
async function fetchRecipes() {
  try {
    const res = await serverFetch(`${API_URL}/recipes/in-season`, { next: { revalidate: 300 } });
    if (!res.ok) return [];
    const rows = await res.json();
    return Array.isArray(rows) ? rows : [];
  } catch {
    // serverFetch reported a failed read; the recipes block is left out
    return [];
  }
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "season_page" });
  return landingMetadata({
    title: t("meta_title"),
    description: t("meta_description"),
    path: SEASON_PAGE_PATH,
    locale,
  });
}

/** @param {unknown} raw `?page=` as the URL gave it */
function pageFrom(raw) {
  const n = Number.parseInt(String(raw ?? ""), 10);
  return Number.isFinite(n) && n >= 1 && n <= MAX_PAGE ? n : 1;
}

/** MEH-4406 (review of #6505): a season with more than one page of
 *  businesses gets plain links to the next and previous page, so none is cut
 *  off. Server-rendered links, so a crawler follows them too.
 *  @param {{ page: number, hasNext: boolean, t: (key: string) => string }} props */
function SeasonPager({ page, hasNext, t }) {
  if (page <= 1 && !hasNext) return null;
  /** @param {number} n */
  const href = (n) => (n <= 1 ? SEASON_PAGE_PATH : `${SEASON_PAGE_PATH}?page=${n}`);
  const cls = "font-semibold text-primary hover:underline underline-offset-4";
  return (
    <nav aria-label={t("aria_label")} className="mt-4 flex items-center justify-between gap-3" data-testid="season-pager">
      {page > 1 ? <Link href={href(page - 1)} className={cls}><MarkedText mark="back">{t("prev")}</MarkedText></Link> : <span />}
      {hasNext ? <Link href={href(page + 1)} className={cls}><MarkedText mark="next">{t("next")}</MarkedText></Link> : null}
    </nav>
  );
}

/** One holiday: a full-width row with a forward chevron when it has a page,
 *  the same words with nothing to press when it has none (Pesach; Sapir's
 *  card, 29/12/2026). The chevron flips for /en, as in OwnerRow.
 *  @param {{ href: string | null, className: string, testId?: string, children: import("react").ReactNode }} props */
function HolidayRow({ href, className, testId, children }) {
  const box = `flex items-center gap-3 ${className}`;
  const words = <span className="min-w-0 flex-1">{children}</span>;
  if (!href) return <div className={box} data-testid={testId}>{words}</div>;
  return (
    <Link href={href} className={`group rounded focus-ring ${box}`} data-testid={testId}>
      {words}
      <CaretLeft size={20} aria-hidden="true" className="shrink-0 text-primary ltr:rotate-180" />
    </Link>
  );
}

/** The nearest holiday as a row of businesses that fit it (Sapir's card,
 *  29/12/2026): its name and date alone did not say what to buy.
 *  @param {{ shelf: { rows: any[], href: string }, heading: string, dateLine: string, cta: string }} props */
function NextHolidayShelf({ shelf, heading, dateLine, cta }) {
  return (
    <section className="mt-12" aria-labelledby="season-next-holiday" data-testid="season-holiday-shelf">
      <SectionHeading id="season-next-holiday">{heading}</SectionHeading>
      <p className="mt-1 text-base text-fg-muted">{dateLine}</p>
      {/* xl: four whole cards, the same columns as the grid above. */}
      <CardRail className="mt-4" colClassName="auto-cols-[78%] sm:max-md:auto-cols-[20rem] xl:auto-cols-[calc((100%-3rem)/4)]">
        {shelf.rows.map((p) => (
          <ProducerCard key={p.id} producer={p} referrer="season-hub" />
        ))}
      </CardRail>
      <Link href={shelf.href} className="mt-1 inline-flex min-h-touch items-center gap-1 rounded text-sm font-semibold text-primary hover:text-primary-dark focus-ring">
        {cta}
        <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
      </Link>
    </section>
  );
}

/** The holidays by date. 24/12/2026: the nearest one large, the rest quieter;
 *  identical boxes gave a holiday next month and one a year away the same
 *  weight. 29/12/2026: the rest are rows with a chevron, since bare text did
 *  not show that it can be pressed.
 *  @param {{ holidays: ReturnType<typeof holidaysByNextDate>, leading: boolean, heading: string, nameOf: (key: string) => string, dateOf: (h: { day?: string | null }) => string }} props
 *    leading: draw the nearest one here, large; false when its businesses have
 *    a row of their own above. */
function HolidayList({ holidays, leading, heading, nameOf, dateOf }) {
  const [next, ...later] = holidays;
  if (!next || (!leading && later.length === 0)) return null;
  return (
    <section className="mt-12" aria-labelledby="season-holidays" data-testid="season-holidays">
      <SectionHeading id="season-holidays">{heading}</SectionHeading>
      {leading && (
        <HolidayRow href={next.href} className="mt-4 pb-4" testId="season-next-holiday">
          <span className={`block font-headline-display text-3xl font-bold md:text-5xl ${next.href ? "text-primary group-hover:underline" : "text-fg"}`}>{nameOf(next.key)}</span>
          <span className="mt-1 block text-lg text-fg">{dateOf(next)}</span>
        </HolidayRow>
      )}
      {later.length > 0 && (
        <ul className={`grid border-t border-border sm:grid-cols-2 sm:gap-x-12 ${leading ? "" : "mt-4"}`} data-testid="season-later-holidays">
          {later.map((h) => (
            <li key={h.key} className="border-b border-border">
              <HolidayRow href={h.href} className="min-h-[60px] py-2.5">
                <span className="block font-semibold text-fg group-hover:text-primary">{nameOf(h.key)}</span>
                <span className="block text-sm text-fg-muted">{dateOf(h)}</span>
              </HolidayRow>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** @param {{ params: Promise<{ locale: string }>, searchParams?: Promise<Record<string, string | string[] | undefined>> }} props */
export default async function SeasonHubPage({ params, searchParams }) {
  const { locale } = await params;
  const page = pageFrom((await searchParams)?.page);
  setRequestLocale(locale);
  // Shared words are read from their one key (messages-hygiene): the holiday
  // pages' breadcrumb, count and back link, the account sheet's owner question.
  const [t, tH, tHome, tP, tAccount, tPage, tNav] = await Promise.all([
    getTranslations({ locale, namespace: "season_page" }),
    getTranslations({ locale, namespace: "holidays" }),
    getTranslations({ locale, namespace: "home.seasonal_recipes" }),
    getTranslations({ locale, namespace: "holiday_pages" }),
    getTranslations({ locale, namespace: "account.sheet" }),
    getTranslations({ locale, namespace: "common.pagination" }),
    getTranslations({ locale, namespace: "nav.footer" }),
  ]);
  const [{ items, total }, recipes] = await Promise.all([fetchInSeason(page), fetchRecipes()]);
  // A page past the end is a stale or hand-typed link, not an empty season.
  if (page > 1 && items.length === 0) notFound();
  await connection();
  // Per request (connection() above), so the server never caches a day.
  // eslint-disable-next-line no-restricted-syntax -- a server component after connection(): read once per request, never hydrated
  const today = israelToday();
  const holidays = holidaysByNextDate(today);
  const nextHoliday = holidays[0];
  const shelf = nextHoliday ? await fetchSeasonHolidayShelf(nextHoliday.key, items.map((p) => p.id)) : null;
  /** @param {{ day?: string | null }} h */
  const holidayDate = (h) =>
    formatDate(/** @type {string} */ (h.day), locale, String(h.day).slice(0, 4) === today.slice(0, 4) ? "long" : "longYear");

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-8 md:py-12" data-testid="season-page">
      {/* The footer link and this H1 are one string, nav.footer.season. */}
      <Breadcrumb className="mb-4" items={[{ href: "/producers", label: tP("breadcrumb_producers") }, { label: tNav("season") }]} />
      <PageTitle kind="page">{tNav("season")}</PageTitle>
      <p className="mt-3 max-w-read text-base leading-relaxed text-fg-muted">{t("intro")}</p>

      <section className="mt-3" aria-labelledby="season-businesses">
        {/* The page title says the same just above, so it is for screen readers only. */}
        <SectionHeading id="season-businesses" className="sr-only">{t("businesses_heading")}</SectionHeading>
        {items.length === 0 ? (
          <div className="mt-6 max-w-3xl" data-testid="season-empty">
            <p className="text-base text-fg">{t("businesses_empty")}</p>
            <BackLink className="mt-3" href="/producers" label={tP("back_to_hub")} />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-2 gap-3 md:gap-6 lg:grid-cols-3 xl:grid-cols-4" data-testid="season-grid">
            {items.map((p) => (
              <ProducerCard key={p.id} producer={p} referrer="season-hub" statedBadges={SEASON_BADGES} />
            ))}
          </div>
        )}
        {total > items.length && (
          <p className="mt-4 text-sm text-fg-muted">{tP("showing", { shown: items.length, total })}</p>
        )}
        {items.length > 0 && <p className="mt-4 max-w-read text-sm text-fg-muted">{t("businesses_note")}</p>}
        <SeasonPager page={page} hasNext={(page - 1) * PER_PAGE + items.length < total} t={tPage} />
      </section>

      {recipes.length > 0 && (
        <section className="mt-12" aria-labelledby="season-recipes" data-testid="season-recipes">
          <SectionHeading id="season-recipes">{tHome("heading")}</SectionHeading>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
            {recipes.map((r) => (
              <RecipeCard key={r.id} slug={r.producer_slug} recipe={r} byline={tHome("byline", { business: r.producer_name })} />
            ))}
          </div>
        </section>
      )}

      {shelf && (
        <NextHolidayShelf
          shelf={shelf}
          heading={tH.has(`${nextHoliday.key}.shelf_heading`) ? tH(`${nextHoliday.key}.shelf_heading`) : tH(`${nextHoliday.key}.name`)}
          dateLine={tP("date_line", { name: tH(`${nextHoliday.key}.name`), date: holidayDate(nextHoliday) })}
          cta={tH(`${nextHoliday.key}.cta`)}
        />
      )}

      <HolidayList holidays={holidays} leading={!shelf} heading={t("holidays_heading")} nameOf={(key) => tH(`${key}.name`)} dateOf={holidayDate} />

      <section className="mt-12 max-w-3xl" aria-labelledby="season-owners" data-testid="season-owners">
        <SectionHeading id="season-owners">{tAccount("biz_cta")}</SectionHeading>
        <p className="mt-2 max-w-read text-base text-fg">{t("owners_text")}</p>
        <p className="mt-3">
          <Link href={GUIDE_PATH} className="tap-area text-sm font-semibold text-primary underline underline-offset-4">
            {t("owners_link")}
          </Link>
        </p>
      </section>
    </div>
  );
}
