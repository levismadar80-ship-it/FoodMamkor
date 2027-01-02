// @ts-check
/**
 * Module:   HomeSeasonalNow
 * Purpose:  «עכשיו בעונה» as one sideways row, inside the businesses list after
 *           its first eight (HomeProducersGrid.jsx). Renders nothing at all
 *           below the 3-business threshold.
 * Touches:  Nothing. Pure presentation over the rows the server shell already
 *           fetched from GET /producers?in_season=true.
 * Does NOT: decide WHO is in season (MEH-4406: an admin's unexpired
 *           `producers.in_season_until`, or the category's calendar season,
 *           cert_badges.in_season_now_clause) and does NOT filter by date — the API answered that
 *           question already, against the Israel calendar day.
 * Related:  app/[locale]/page.js (the fetch), home/HomeProducersGrid.jsx (the
 *           place), home/HomeHolidayShelf.jsx (the holiday, lower on the page),
 *           docs/decisions/ADR-046-home-section-order.md (why here).
 * History:  MEH-1287 chunk B (creation) · MEH-3080 (a part of the seasonal
 *           section) · MEH-4467 (Sapir 28/12/2026: out of that section, one row
 *           after eight businesses; a grid of seven was two phone screens) ·
 *           MEH-4406 (29/12/2026: the heading is the link, with an arrow).
 */
"use client";

import { useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import ProducerCard from "@/components/ProducerCard";
import CardRail from "@/components/ui/CardRail";
import { surfaceLook } from "@/components/ui/surface-look";
import SectionHeading from "@/components/ui/SectionHeading";
import { SEASON_BADGES } from "@/lib/badges";
import { useIntentPrefetch } from "@/lib/use-intent-prefetch"; // MEH-4088

// ADDENDUM-4 §category A. THREE, not one: a curated "now in season" strip
// showing a single business reads as an ad for that business rather than as an
// editorial selection, and the module's whole claim is that somebody chose
// among options. Below the threshold the row does not render — no heading,
// no empty state, nothing to explain (the card: "אם אין בחירה פעילה — המודול
// לא מרונדר").
export const SEASONAL_MIN_PRODUCERS = 3;

/** MEH-4406: the season hub (app/[locale]/producers/season/page.js). */
const SEASON_PAGE_PATH = "/producers/season";

/** The row's businesses, or none below the threshold. @param {any[] | null | undefined} producers @returns {any[]} */
export function seasonRowOf(producers) {
  return Array.isArray(producers) && producers.length >= SEASONAL_MIN_PRODUCERS ? producers : [];
}

/** The season hub gathers the businesses, recipes and holidays (MEH-4406).
 *  The words stand where no «עכשיו בעונה» heading does (HomeHolidayShelf.jsx). */
export function SeasonHubLink() {
  const t = useTranslations("home.seasonal");
  const intent = useIntentPrefetch();
  return (
    <Link
      prefetch={false}
      {...intent(SEASON_PAGE_PATH)}
      href={SEASON_PAGE_PATH}
      data-testid="home-season-hub-link"
      className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    >
      {t("all_link")}
      <ArrowLeft size={16} className="ltr:rotate-180" aria-hidden="true" />
    </Link>
  );
}

/**
 * @param {{ producers?: any[] | null, shownIds?: Array<string | number> }} props
 *   shownIds — the businesses the list around the row shows: they come last,
 *   so the first cards are ones the reader has not met. None is dropped.
 */
export default function HomeSeasonalNow({ producers, shownIds = [] }) {
  const t = useTranslations();
  const intent = useIntentPrefetch();
  // The first list holds: «show more» must not reshuffle the row.
  const [firstShown] = useState(() => new Set(shownIds.map(String)));
  const rows = seasonRowOf(producers);
  if (rows.length === 0) return null;
  const isShown = (/** @type {any} */ p) => firstShown.has(String(p.id));
  const ordered = [...rows.filter((p) => !isShown(p)), ...rows.filter(isShown)];
  return (
    <section data-testid="home-seasonal-now" aria-labelledby="home-seasonal-heading">
      {/* Sapir 29/12/2026, like Airbnb's rows: an arrow at the end of the
          heading's line instead of a sentence that repeated it. The heading is
          the link and its area covers the whole line. */}
      <div className="group relative mb-3 flex min-h-touch items-center justify-between gap-3">
        <SectionHeading id="home-seasonal-heading">
          <Link
            prefetch={false}
            {...intent(SEASON_PAGE_PATH)}
            href={SEASON_PAGE_PATH}
            data-testid="home-season-hub-link"
            className="after:absolute after:inset-0 after:rounded focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary"
          >
            {t("home.seasonal.heading")}
          </Link>
        </SectionHeading>
        {/* No pointer events: in English the arrow is rotated, a rotated box
            sits above the link's area, and a tap on it went nowhere. */}
        <span aria-hidden="true" className={`${surfaceLook("sand", "round", "none")} pointer-events-none flex size-9 shrink-0 items-center justify-center text-text transition-colors group-hover:bg-border`}>
          <ArrowLeft size={18} weight="bold" className="ltr:rotate-180" />
        </span>
      </div>
      {/* A phone shows two whole cards, the size of the list's own, and the
          edge of a third, which says there is more to swipe. */}
      <CardRail size="small" data-testid="home-seasonal-row">
        {ordered.map((p) => (
          <ProducerCard key={p.id} producer={p} referrer="home-seasonal" statedBadges={SEASON_BADGES} />
        ))}
      </CardRail>
    </section>
  );
}
