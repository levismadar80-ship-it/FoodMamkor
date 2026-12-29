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
 *           after eight businesses; a grid of seven was two phone screens).
 */
"use client";

import { useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import ProducerCard from "@/components/ProducerCard";
import CardRail from "@/components/ui/CardRail";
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

/** The season hub gathers the businesses, recipes and holidays (MEH-4406). */
export function SeasonHubLink() {
  const t = useTranslations("home.seasonal");
  const intent = useIntentPrefetch();
  return (
    <Link
      prefetch={false}
      {...intent(SEASON_PAGE_PATH)}
      href={SEASON_PAGE_PATH}
      data-testid="home-season-hub-link"
      className="inline-flex items-center gap-1 min-h-touch text-sm font-semibold text-primary underline underline-offset-4 hover:text-primary-dark rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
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
  // The first list holds: «show more» must not reshuffle the row.
  const [firstShown] = useState(() => new Set(shownIds.map(String)));
  const rows = seasonRowOf(producers);
  if (rows.length === 0) return null;
  const isShown = (/** @type {any} */ p) => firstShown.has(String(p.id));
  const ordered = [...rows.filter((p) => !isShown(p)), ...rows.filter(isShown)];
  return (
    <section data-testid="home-seasonal-now" aria-labelledby="home-seasonal-heading">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <SectionHeading id="home-seasonal-heading">{t("home.seasonal.heading")}</SectionHeading>
        <SeasonHubLink />
      </div>
      {/* A phone shows two whole cards, the size of the list's own, and the
          edge of a third, which says there is more to swipe. */}
      <CardRail colClassName="auto-cols-[43%] sm:max-md:auto-cols-[14rem]" data-testid="home-seasonal-row">
        {ordered.map((p) => (
          <ProducerCard key={p.id} producer={p} referrer="home-seasonal" statedBadges={SEASON_BADGES} />
        ))}
      </CardRail>
    </section>
  );
}
