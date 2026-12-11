// @ts-check
/**
 * Module:   HomeHolidayShelf
 * Purpose:  The homepage holiday shelf (MEH-3993): around a holiday, an
 *           editorial row of 3–5 businesses that match the holiday's search
 *           (chanuka → «שמן זית»), with an eyebrow, a serif heading, a subline
 *           and a link to all the results. Renders nothing below 3 businesses.
 *           MEH-4051: a holiday with a `categorySlug` lists that DB category
 *           first, then businesses naming the holiday's phrase word for word.
 * Touches:  through lib/holiday-shelf-rows.js (GET /categories, /producers),
 *           once, when the shelf
 *           comes near the viewport (a home page load that never scrolls down
 *           sends no request — the suite and the visitors share one per-IP
 *           limit, testing.md «E2E flake prevention»). GET /holiday-mode for
 *           the admin override.
 * Does NOT: take part in the banner single-slot (MEH-879). Until MEH-3993 this
 *           was HolidayBanner, an alert card in that slot with a colour per
 *           holiday and a close button; it is content now, so it has no close
 *           button, keeps nothing in localStorage and uses brand tokens only.
 * Related:  lib/holidays.js (which holiday, which query), HomeSeasonalNow.jsx
 *           (the self-hiding section and the 3-business rule this repeats),
 *           HomeWhatsOn.jsx (the near-viewport fetch and the sideways row).
 * History:  MEH-55 (banner) · MEH-879 (single-slot) · MEH-3986 (dismissal) ·
 *           MEH-3993 (shelf) · MEH-4051 (category, not free text) ·
 *           MEH-4285 (link to the holiday page) · 05/12 (the rows come
 *           with the page: `seed`, from lib/holiday-shelf-ssr.js).
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-4088
import { getActiveHoliday } from "@/lib/holidays";
import { useMountMoment } from "@/lib/use-client-store";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";
import { HOLIDAY_PAGE_MIN, holidayPageHref } from "@/lib/holiday-pages";
import ProducerCard from "@/components/ProducerCard";
import SectionHeading from "@/components/ui/SectionHeading";
import api from "@/lib/api";
import useNearViewport from "@/hooks/useNearViewport";
import { SEASONAL_MIN_PRODUCERS } from "./HomeSeasonalNow";

export { HOLIDAY_SHELF_MAX };
/** Same preload distance as the «מה קורה» rows (HomeWhatsOn.jsx:70). */
const PRELOAD_MARGIN = "600px 0px";

/** What the shelf's rows answer: the category when the holiday has one. @param {any} holiday */
function queryOf(holiday) {
  return holiday?.categorySlug ? `category:${holiday.categorySlug}` : holiday?.searchParams?.q;
}

/**
 * The shelf's rows, minus businesses the grid above already shows: with 34
 * businesses on the site, משק פנחס sat in the grid and again on the shelf
 * (MEH-3080, 11/12). A shown business stays only while the shelf needs it to
 * reach its minimum, so a small category keeps its shelf.
 * @param {any[]} rows @param {Array<string | number>} shownIds
 */
export function withoutShown(rows, shownIds) {
  if (!shownIds?.length) return rows;
  const shown = new Set(shownIds.map(String));
  const fresh = rows.filter((p) => !shown.has(String(p.id)));
  if (fresh.length >= SEASONAL_MIN_PRODUCERS) return fresh;
  const repeats = rows.filter((p) => shown.has(String(p.id)));
  return [...fresh, ...repeats.slice(0, SEASONAL_MIN_PRODUCERS - fresh.length)];
}

/**
 * @param {{ seed?: { key: string, upcoming?: boolean, asOf?: string, rows: any[], href: string | null, categoryCount: number } | null, shownIds?: Array<string | number> }} props
 *   seed — the server's read (lib/holiday-shelf-ssr.js): with it the shelf is
 *   drawn in the first HTML instead of being inserted above «מה קורה» after
 *   the page painted (05/12, MEH-4110 pattern). null → the browser reads it, as before.
 * shownIds — the businesses the grid above already shows (MEH-3080, 11/12):
 *   the shelf leaves them out while it still has its minimum without them.
 */
export default function HomeHolidayShelf({ seed = null, shownIds = [] }) {
  const t = useTranslations("group_buys.holiday_banner");
  // MEH-2741: the holiday's own words live under `holidays.<key>`.
  const tHoliday = useTranslations("holidays");
  const intent = useIntentPrefetch();
  // The seeded holiday keeps the server's «upcoming» (a key alone reads as an
  // admin override, which is never upcoming), so the eyebrow is right in the
  // first HTML and does not change after hydration.
  // It resolves on the seed's own moment, never the clock: a client component
  // that reads the clock while the page is prerendered fails the build.
  const [seeded] = useState(() => {
    const found = seed?.asOf ? getActiveHoliday(seed.key, new Date(seed.asOf)) : null;
    return found ? { ...found, upcoming: Boolean(seed?.upcoming) } : null;
  });
  // MEH-882: after hydration the date-based holiday stands (read on the
  // mount moment, so the prerender never reads the clock); the admin override
  // (/holiday-mode) only replaces it.
  const mountMoment = useMountMoment();
  const dateHoliday = useMemo(
    () => (mountMoment ? getActiveHoliday(null, mountMoment) : seeded),
    [mountMoment, seeded]
  );
  const [forcedHoliday, setForcedHoliday] = useState(/** @type {any} */ (null));
  const holiday = forcedHoliday ?? dateHoliday;
  // The rows remember which query they answer, so an admin override that
  // swaps the holiday never shows the old holiday's businesses under the new
  // heading while the new request is in flight.
  const [result, setResult] = useState(() => {
    return /** @type {{ query: string | null, href: string | null, rows: any[], categoryCount?: number }} */ (
      seeded
        ? { query: queryOf(seeded) ?? null, href: seed?.href ?? null, rows: seed?.rows ?? [], categoryCount: seed?.categoryCount }
        : { query: null, href: null, rows: [] }
    );
  });

  useEffect(() => {
    api
      .get("/holiday-mode")
      .then((r) => {
        if (r.data?.enabled && r.data?.key) {
          const forced = getActiveHoliday(r.data.key);
          if (forced) setForcedHoliday(forced);
        }
      })
      .catch(() => { /* fail-open — the date-based holiday stands */ });
  }, []);

  // MEH-4051: what the rows answer — the category when the holiday has one.
  const query = queryOf(holiday);
  // Observe only while there is a holiday to fetch for.
  const [sentinelRef, near] = useNearViewport(PRELOAD_MARGIN, !!holiday);
  useEffect(() => {
    if (!near || !query) return undefined;
    // The server already answered this query (05/12, MEH-4110 pattern): no second read.
    if (result.query === query) return undefined;
    let alive = true;
    // MEH-4051: the holiday's category first, then businesses that name the
    // holiday's phrase word for word (lib/holiday-shelf-rows.js).
    loadHolidayShelfRows(holiday, HOLIDAY_SHELF_MAX)
      .then(({ rows, href, categoryCount }) => ({ query, href, rows, categoryCount }))
      .catch(() => ({ query, href: null, rows: [] }))
      .then((next) => { if (alive) setResult(next); });
    return () => { alive = false; };
    // `holiday` changes only with `query` (the date or the admin override).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, query]);

  // The first list holds: the grid grows as people scroll, and the shelf
  // should not reshuffle under them.
  const [firstShown] = useState(() => shownIds);
  if (!holiday) return null;
  const rows = withoutShown(result.query === query ? result.rows : [], firstShown);
  // Nothing on screen until there are enough businesses; the 1px sentinel is
  // what lets the shelf know the reader is getting close.
  if (rows.length < SEASONAL_MIN_PRODUCERS || !result.href) {
    return <div ref={sentinelRef} aria-hidden="true" className="h-px" data-testid="home-holiday-shelf-sentinel" />;
  }

  const key = holiday.key;
  const name = tHoliday(`${key}.name`);
  // A holiday without shelf words of its own falls back to the words it
  // already has: heading → name, subline → tagline, link → cta.
  const heading = tHoliday.has(`${key}.shelf_heading`) ? tHoliday(`${key}.shelf_heading`) : name;
  const eyebrow = holiday.upcoming ? t("eyebrow", { name }) : name;
  // MEH-4285: when the holiday's category alone holds enough businesses for
  // its page to be indexed, the link goes to the holiday's own page (the one
  // URL per holiday that Google ranks; it lists that category). When the
  // shelf was topped up from the free text, that page would be thin or empty,
  // so the link keeps the category list or the search.
  const pageHref = (result.categoryCount ?? 0) >= HOLIDAY_PAGE_MIN ? holidayPageHref(key) : null;
  const href = pageHref ?? result.href;

  return (
    <section
      className="max-w-7xl mx-auto px-4 pb-10"
      // MEH-991: VRT hides this date-dependent section (e2e/visual/parity.css).
      data-testid="home-holiday-shelf"
      aria-labelledby="home-holiday-shelf-heading"
    >
      {/* The eyebrow + 32×1px gold rule of HomeCategoryGrid.jsx:65 — the
          home's one eyebrow pattern. Hidden when it would repeat the heading. */}
      {eyebrow !== heading && (
        <span className="flex items-center gap-3 font-medium text-2xs text-accent mb-1">
          {eyebrow}
          <span className="inline-block w-8 h-px bg-accent" aria-hidden="true" />
        </span>
      )}
      <SectionHeading id="home-holiday-shelf-heading">{heading}</SectionHeading>
      <p className="mt-1 text-body-md text-fg-muted">{tHoliday(`${key}.tagline`)}</p>
      {/* A phone scrolls the row sideways (HomeWhatsOn.jsx:575); from lg it is
          a 3-up grid like «עכשיו בעונה», and cards 4–5 stay for the phone. */}
      {/* MEH-4547: that trim is the design, so 69-viewport-parity.spec.ts skips it. */}
      <ul data-parity-trim className="mt-4 flex gap-3 overflow-x-auto pb-2 scrollbar-hide snap-x snap-proximity -mx-4 px-4 scroll-px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0 lg:pb-0">
        {rows.map((p) => (
          <li key={p.id} className="w-[78%] shrink-0 snap-start sm:w-80 lg:w-auto lg:[&:nth-child(n+4)]:hidden">
            <ProducerCard producer={p} referrer="home-holiday" />
          </li>
        ))}
      </ul>
      <div className="mt-1">
        {/* DESIGN.md «Text links look tappable without hover» (MEH-2831). */}
        {/* MEH-4088: loads /producers on intent, like the category tiles. */}
        <Link
          prefetch={false}
          {...intent(href)}
          href={href}
          className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {tHoliday(`${key}.cta`)}
          <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
