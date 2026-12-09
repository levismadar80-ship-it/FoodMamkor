// @ts-check
/**
 * Module:   HomeHolidayShelf
 * Purpose:  The homepage holiday shelf (MEH-3993): around a holiday, an
 *           editorial row of 3–5 businesses that match the holiday's search
 *           (chanuka → «שמן זית»), with an eyebrow, a serif heading, a subline
 *           and a link to all the results. Renders nothing below 3 businesses.
 *           MEH-4051: a holiday with a `categorySlug` lists that DB category
 *           first, then businesses naming the holiday's phrase word for word.
 * Touches:  nothing on a normal load: MEH-3993, 05/12 sends the holiday and its rows
 *           with the page (lib/holiday-shelf-ssr.js), so the section is in the
 *           first HTML and nothing is inserted above «מה קורה» later. Only
 *           when the server could not read them: lib/holiday-shelf-rows.js
 *           (GET /categories, /producers) once, when the shelf comes near the
 *           viewport, and GET /holiday-mode for the admin override.
 * Does NOT: take part in the banner single-slot (MEH-879). Until MEH-3993 this
 *           was HolidayBanner, an alert card in that slot with a colour per
 *           holiday and a close button; it is content now, so it has no close
 *           button, keeps nothing in localStorage and uses brand tokens only.
 * Related:  lib/holidays.js (which holiday, which query), HomeSeasonalNow.jsx
 *           (the self-hiding section and the 3-business rule this repeats),
 *           HomeWhatsOn.jsx (the near-viewport fetch and the sideways row).
 * History:  MEH-55 (banner) · MEH-879 (single-slot) · MEH-3986 (dismissal) ·
 *           MEH-3993 (shelf) · MEH-4051 (category, not free text) ·
 *           MEH-4285 (link to the holiday page) · MEH-3993, 05/12 (rows with the page).
 */
"use client";

import { useEffect, useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-4088
import { getActiveHoliday } from "@/lib/holidays";
import { HOLIDAY_SHELF_MAX, holidayShelfQuery, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";
import { israelToday } from "@/lib/israel-date";
import { HOLIDAY_PAGE_MIN, holidayPageHref } from "@/lib/holiday-pages";
import ProducerCard from "@/components/ProducerCard";
import SectionHeading from "@/components/ui/SectionHeading";
import api from "@/lib/api";
import useNearViewport from "@/hooks/useNearViewport";
import { SEASONAL_MIN_PRODUCERS } from "./HomeSeasonalNow";

// MEH-3993, 05/12: the cap lives with the rows, so the server seed can read it
// without importing this client module.
export { HOLIDAY_SHELF_MAX } from "@/lib/holiday-shelf-rows";
/** Same preload distance as the «מה קורה» rows (HomeWhatsOn.jsx:70). */
const PRELOAD_MARGIN = "600px 0px";

/**
 * @param {{ initialSeed?: import("@/lib/holiday-shelf-ssr").HolidaySeed | null }} props
 *   MEH-3993, 05/12: the holiday and its rows from the server. null = the server
 *   could not decide; the shelf then reads both itself, as before.
 */
export default function HomeHolidayShelf({ initialSeed = null }) {
  const t = useTranslations("group_buys.holiday_banner");
  // MEH-2741: the holiday's own words live under `holidays.<key>`.
  const tHoliday = useTranslations("holidays");
  const intent = useIntentPrefetch();
  // MEH-3993, 05/12: with a seed, the first render is the server's (same holiday,
  // same rows), so the HTML and the hydration render agree.
  const [holiday, setHoliday] = useState(/** @type {any} */ (initialSeed ? initialSeed.holiday : null));
  // The rows remember which query they answer, so an admin override that
  // swaps the holiday never shows the old holiday's businesses under the new
  // heading while the new request is in flight.
  const [result, setResult] = useState(/** @type {{ query: string | null, href: string | null, rows: any[], categoryCount?: number }} */ (initialSeed?.shelf ?? { query: null, href: null, rows: [] }));

  useEffect(() => {
    // MEH-3993, 05/12: the server already applied the date and the override —
    // unless the page came from the cache on an earlier Israel day.
    if (initialSeed && initialSeed.day === israelToday()) return;
    // MEH-882: the date-based holiday resolves without the network; the admin
    // override (/holiday-mode) only replaces it.
    setHoliday(getActiveHoliday());
    api
      .get("/holiday-mode")
      .then((r) => {
        if (r.data?.enabled && r.data?.key) {
          const forced = getActiveHoliday(r.data.key);
          if (forced) setHoliday(forced);
        }
      })
      .catch(() => { /* fail-open — the date-based holiday stands */ });
  }, [initialSeed]);

  // MEH-4051: what the rows answer — the category when the holiday has one.
  const query = holidayShelfQuery(holiday);
  // Observe only while there is a holiday to fetch for.
  // MEH-3993, 05/12: rows that came with the page are never read again.
  const answered = result.query === query;
  const [sentinelRef, near] = useNearViewport(PRELOAD_MARGIN, !!holiday && !answered);
  useEffect(() => {
    if (!near || !query || answered) return undefined;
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

  if (!holiday) return null;
  const rows = result.query === query ? result.rows : [];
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
      <ul className="mt-4 flex gap-3 overflow-x-auto pb-2 scrollbar-hide snap-x snap-proximity -mx-4 px-4 scroll-px-4 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-4 lg:overflow-visible lg:px-0 lg:pb-0">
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
