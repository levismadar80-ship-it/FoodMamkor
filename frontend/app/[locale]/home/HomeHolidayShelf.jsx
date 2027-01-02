// @ts-check
/**
 * Module:   HomeHolidayShelf
 * Purpose:  The home page's holiday section (MEH-3080, 11/12): the
 *           holiday's heading, its shelf of businesses and its story after
 *           them (HomeHolidayStory.jsx), under one heading. Each part keeps its
 *           own rule and hides alone; with no holiday the section is not drawn.
 *           «עכשיו בעונה» (HomeSeasonalNow.jsx) was a part of it until
 *           28/12/2026; it is a row inside the businesses list now.
 *
 *           The shelf part (MEH-3993): around a holiday, an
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
 *           (the 3-business rule this repeats, and the season hub link),
 *           HomeWhatsOn.jsx (the near-viewport fetch and the sideways row).
 * History:  MEH-55 (banner) · MEH-879 (single-slot) · MEH-3986 (dismissal) ·
 *           MEH-3993 (shelf) · MEH-4051 (category, not free text) ·
 *           MEH-4285 (link to the holiday page) · 05/12 (the rows come
 *           with the page: `seed`, from lib/holiday-shelf-ssr.js) ·
 *           MEH-3080 (11/12: the story and «עכשיו בעונה» joined it) ·
 *           MEH-4467 (28/12: «עכשיו בעונה» moved up into the list).
 */
"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-4088
import { getActiveHoliday } from "@/lib/holidays";
import { useMountMoment } from "@/lib/use-client-store";
import { useNow } from "@/lib/use-israel-today";
import { HOLIDAY_SHELF_MAX, loadHolidayShelfRows } from "@/lib/holiday-shelf-rows";
import { HOLIDAY_PAGE_MIN, holidayPageHref } from "@/lib/holiday-pages";
import ProducerCard from "@/components/ProducerCard";
import CardRail from "@/components/ui/CardRail";
import SectionHeading from "@/components/ui/SectionHeading";
import api from "@/lib/api";
import useNearViewport from "@/hooks/useNearViewport";
import useActiveHoliday from "@/lib/use-active-holiday";
import { storyForHoliday, STORIES } from "@/lib/stories";
import { SEASONAL_MIN_PRODUCERS, SeasonHubLink } from "./HomeSeasonalNow";
import HomeHolidayStory from "./HomeHolidayStory";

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
 * What the shelf holds before it asks: the server's answer, when there is one.
 * @param {any} seeded the seed's holiday @param {any} seed
 * @returns {{ query: string | null, href: string | null, rows: any[], categoryCount?: number }}
 */
function firstResult(seeded, seed) {
  if (!seeded) return { query: null, href: null, rows: [] };
  return { query: queryOf(seeded) ?? null, href: seed?.href ?? null, rows: seed?.rows ?? [], categoryCount: seed?.categoryCount };
}

/**
 * The holiday's heading, and the small line above it.
 * @param {any} holiday @param {any} tHoliday translations of `holidays` @param {any} t of `group_buys.holiday_banner`
 */
function holidayHead(holiday, tHoliday, t) {
  const key = holiday.key;
  const name = tHoliday(`${key}.name`);
  // A holiday without shelf words of its own falls back to the words it
  // already has: heading → name, subline → tagline, link → cta.
  const heading = tHoliday.has(`${key}.shelf_heading`) ? tHoliday(`${key}.shelf_heading`) : name;
  const label = holiday.upcoming ? t("eyebrow", { name }) : name;
  // Hidden when it would repeat the heading.
  return { heading, eyebrow: label === heading ? null : label };
}

/**
 * @param {{ seed?: { key: string, upcoming?: boolean, asOf?: string, rows: any[], href: string | null, categoryCount: number } | null, shownIds?: Array<string | number>, seasonIds?: Array<string | number>, stories?: import("@/lib/stories").Story[] }} props
 *   seed — the server's read (lib/holiday-shelf-ssr.js): with it the shelf is
 *   drawn in the first HTML instead of being inserted above «מה קורה» after
 *   the page painted (05/12, MEH-4110 pattern). null → the browser reads it, as before.
 * shownIds — the businesses the grid above already shows (MEH-3080, 11/12):
 *   the shelf leaves them out while it still has its minimum without them.
 * seasonIds — the businesses of the «עכשיו בעונה» row, left out the same way.
 *   With that row on the page the link to the season hub is there, not here.
 * stories — for tests; the page passes nothing and reads the registry.
 */
export default function HomeHolidayShelf({ seed = null, shownIds = [], seasonIds = [], stories = STORIES }) {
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
  // Without a seed (the server's read failed or ran out of time), the first
  // render still knows the date's holiday from the layout's render time, the
  // same moment the server drew with, so the heading is the holiday's from
  // the first HTML and is not swapped in when the rows arrive (MEH-3080 review).
  const renderNow = useNow();
  const dateHoliday = useMemo(
    () => (mountMoment ? getActiveHoliday(null, mountMoment) : seeded ?? getActiveHoliday(null, renderNow)),
    [mountMoment, seeded, renderNow]
  );
  const [forcedHoliday, setForcedHoliday] = useState(/** @type {any} */ (null));
  const holiday = forcedHoliday ?? dateHoliday;
  // MEH-3994 / MEH-4300: the story follows the holiday of the day the layout
  // rendered with, so the server HTML and the hydration render agree.
  const storyHoliday = useActiveHoliday();
  const story = storyForHoliday(storyHoliday?.key, stories);
  // The rows remember which query they answer, so an admin override that
  // swaps the holiday never shows the old holiday's businesses under the new
  // heading while the new request is in flight.
  const [result, setResult] = useState(() => firstResult(seeded, seed));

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
  // Observe only while there are rows to fetch. A seeded shelf has none, and no
  // sentinel; when the holiday then changes (the admin override, or a new day on
  // a cached page) this turns true in the render that draws the sentinel. With
  // `!!holiday` it was true from the start, looked once, found no sentinel, and
  // the new holiday's businesses never came (2/1/2027, the day Tu Bishvat's seed began).
  const [sentinelRef, near] = useNearViewport(PRELOAD_MARGIN, !!holiday && result.query !== query);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- holiday changes only together with query
  }, [near, query]);

  // The first list holds: the grid grows as people scroll, and the shelf
  // should not reshuffle under them.
  const [firstShown] = useState(() => [...shownIds, ...seasonIds]);
  const rows = holiday ? withoutShown(result.query === query ? result.rows : [], firstShown) : [];
  const shelfShown = rows.length >= SEASONAL_MIN_PRODUCERS && !!result.href;
  // The holiday's rows are not read yet (no seed): its heading and subline
  // hold their place, so nothing is swapped or added above when they arrive.
  const shelfPending = !!holiday && result.query !== query;
  // The holiday part leads when the shelf (or its pending read) or the story is there.
  const headHoliday = shelfShown || shelfPending ? holiday : story ? storyHoliday : null;
  // The story line only under the holiday it belongs to: the shelf's holiday
  // and the story's holiday come from two reads and can disagree for a moment.
  const headStory = headHoliday && story && headHoliday.key === storyHoliday?.key ? story : null;
  // The 1px sentinel is what lets the shelf know the reader is getting close,
  // so it stays in the page while the shelf still waits for its businesses.
  const sentinel = holiday && !shelfShown
    ? <div ref={sentinelRef} aria-hidden="true" className="h-px" data-testid="home-holiday-shelf-sentinel" />
    : null;
  if (!headHoliday) return sentinel;

  const { eyebrow, heading } = holidayHead(headHoliday, tHoliday, t);

  return (
    <section
      className="max-w-7xl mx-auto px-4 pb-10"
      // MEH-991: VRT hides the date-dependent part (e2e/visual/parity.css).
      data-testid="home-season"
      aria-labelledby="home-season-heading"
    >
      {/* Words only, no short gold rule beside them (Sapir 27/12: DESIGN.md
          «Do's and Don'ts»). */}
      {eyebrow && <span className="block font-medium text-xs text-accent mb-1">{eyebrow}</span>}
      <SectionHeading id="home-season-heading">{heading}</SectionHeading>
      {(shelfShown || shelfPending) && <p className="mt-1 text-body-md text-fg-muted">{tHoliday(`${holiday.key}.tagline`)}</p>}
      {shelfShown && <HolidayShelfRows holiday={holiday} rows={rows} result={result} intent={intent} />}
      {/* Sapir 13/12: the story comes after the holiday's businesses, with a
          small photo, so the businesses are not pushed down. */}
      <HomeHolidayStory story={headStory} />
      {sentinel}
      {seasonIds.length === 0 && <p className="mt-2"><SeasonHubLink /></p>}
    </section>
  );
}

/**
 * The holiday's businesses and the link to all of them (MEH-3993 · MEH-4285).
 * @param {{ holiday: any, rows: any[], result: { href: string | null, categoryCount?: number }, intent: ReturnType<typeof useIntentPrefetch> }} props
 */
function HolidayShelfRows({ holiday, rows, result, intent }) {
  const tHoliday = useTranslations("holidays");
  const key = holiday.key;
  // MEH-4285: when the holiday's category alone holds enough businesses for
  // its page to be indexed, the link goes to the holiday's own page (the one
  // URL per holiday that Google ranks; it lists that category). When the
  // shelf was topped up from the free text, that page would be thin or empty,
  // so the link keeps the category list or the search.
  const pageHref = (result.categoryCount ?? 0) >= HOLIDAY_PAGE_MIN ? holidayPageHref(key) : null;
  const href = pageHref ?? result.href;
  return (
    <div data-testid="home-holiday-shelf">
      <CardRail className="mt-4" size="small">
        {rows.map((p) => (
          <ProducerCard key={p.id} producer={p} referrer="home-holiday" />
        ))}
      </CardRail>
      <div className="mt-1">
        {/* The arrow is the cue, so no underline (DESIGN.md MEH-2831; Sapir 29/12/2026). */}
        {/* MEH-4088: loads /producers on intent, like the category tiles. */}
        <Link
          prefetch={false}
          {...intent(href)}
          href={href}
          className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {tHoliday(`${key}.cta`)}
          <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
