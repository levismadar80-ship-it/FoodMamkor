// @ts-check
/**
 * Module:   HomeSeasonalNow
 * Purpose:  The "עכשיו בעונה" rows — an editorially curated strip of
 *           businesses whose seasonal mark has not expired. Renders nothing at
 *           all below the 3-business threshold. Since MEH-3080 (11/12) a part
 *           of the one seasonal section (HomeHolidayShelf.jsx).
 * Touches:  Nothing. Pure presentation over the rows the server shell already
 *           fetched from GET /producers?in_season=true.
 * Does NOT: decide WHO is in season (MEH-4406: an admin's unexpired
 *           `producers.in_season_until`, or the category's calendar season,
 *           cert_badges.in_season_now_clause) and does NOT filter by date — the API answered that
 *           question already, against the Israel calendar day.
 * Related:  app/[locale]/page.js (the fetch), home/HomeHolidayShelf.jsx (the section),
 *           home/HomeStaticBlocks.jsx:19 (HomeRecentlyViewed — the self-hiding
 *           section pattern this follows).
 * History:  MEH-1287 chunk B (creation) · MEH-3080 (a part of one section).
 *
 * A new file rather than a sixth export in HomeStaticBlocks.jsx, which is
 * already 296 lines against the repo's `max-lines: 250` budget — adding a
 * module there deepens an existing lint debt to save a file.
 */
"use client";

import { useTranslations } from "next-intl";
import ProducerCard from "@/components/ProducerCard";
import { SEASON_BADGES } from "@/lib/badges";
import Heading from "@/components/ui/Heading";

// ADDENDUM-4 §category A. THREE, not one: a curated "now in season" strip
// showing a single business reads as an ad for that business rather than as an
// editorial selection, and the module's whole claim is that somebody chose
// among options. Below the threshold the section does not render — no heading,
// no empty state, nothing to explain (the card: "אם אין בחירה פעילה — המודול
// לא מרונדר").
export const SEASONAL_MIN_PRODUCERS = 3;

/**
 * MEH-3080 (11/12): a part of the one seasonal section (HomeHolidayShelf.jsx),
 * no longer a section of its own. With a holiday leading the section it
 * carries its own small heading; alone, the section's heading is its own.
 * @param {{ producers?: any[] | null, withHeading?: boolean }} props
 */
export default function HomeSeasonalNow({ producers, withHeading = false }) {
  const t = useTranslations();
  const rows = Array.isArray(producers) ? producers : [];
  if (rows.length < SEASONAL_MIN_PRODUCERS) return null;
  return (
    <div className="mt-6" data-testid="home-seasonal-now">
      {withHeading && (
        // A sub-heading under the holiday's h2: the h3 of the type scale.
        <Heading level={3} className="font-bold mb-3">
          {t("home.seasonal.heading")}
        </Heading>
      )}
      {/* Two a row on a phone, like the main list (HomeProducersGrid): one a
          row made this a third of the phone home page (22/12). Not a side
          scroll: with seven businesses most would stay out of sight. */}
      <div className={`grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3${withHeading ? "" : " mt-4"}`} data-testid="home-seasonal-grid">
        {rows.map((p) => (
          <ProducerCard key={p.id} producer={p} referrer="home-seasonal" statedBadges={SEASON_BADGES} />
        ))}
      </div>
    </div>
  );
}
