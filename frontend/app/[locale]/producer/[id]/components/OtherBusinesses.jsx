// @ts-check
"use client";

import { WIDE_PICTURE } from "@/components/ui/surface-look";
import { useTranslations } from "next-intl";
// MEH-3076: the category name follows the locale (category_names.<slug>).
import { categoryLabel } from "@/lib/category-label";
import { useCityLabel } from "@/lib/place-names-context";

import FadeInSection, { REVEAL_PRESET } from "@/components/FadeInSection";
import ProducerCard from "@/components/ProducerCard";
import CardRail from "@/components/ui/CardRail";
import SectionHeading from "@/components/ui/SectionHeading";

// MEH-1146 chunk C: the discovery loop ("עוד בתי עסק באזור") renders only when
// at least this many same-city businesses (excluding the current one) come
// back — below it the section hides entirely so it never shows a thin 1-2 card
// row. Documented const per the spec.
const MIN_NEARBY_BUSINESSES = 4;
// MEH-102: the similar row needs at least three cards to read as a row.
const MIN_SIMILAR_BUSINESSES = 3;
// One row at every width (CardRail, Sapir 26/12).
const RAIL_MAX = 6;

/**
 * MEH-2592: OTHER businesses — similar (MEH-102) and nearby, one row since 10/12 —
 * (MEH-1146 chunk C) — moved out of ProducerSections to the very end of the
 * page. Before, «בתי עסק דומים» sat between the reviews and the business's own
 * order schedule / location, so a reader left the business and came back
 * twice. Now everything about the business ends with the fine print, and this
 * band follows it: darker cream, so the eye sees where the business stops.
 * Full bleed on phones: its -mx-4 cancels ProducerDetail's px-4 page padding
 * (change the two together, same as the MEH-2593 hero), a rounded band spanning both
 * columns on desktop. Renders nothing when neither row clears its minimum —
 * an empty band would be a coloured gap.
 */
export default function OtherBusinesses({ producer, similarProducers = [], nearbyProducers = [] }) {
  const t = useTranslations();
  const cityLabel = useCityLabel();
  // Design pass 10/12 (Sapir: «רצועה אחת במקום שתיים»): ONE row. Similar
  // businesses first (same category), then businesses in the area that the
  // similar ones did not already show, up to RAIL_MAX cards, the
  // same ones on a phone and a desktop (MEH-4547). The two
  // thresholds stay: three similar, or four in the area, or no row at all.
  const showSimilar = similarProducers.length >= MIN_SIMILAR_BUSINESSES;
  const similar = showSimilar ? similarProducers : [];
  const shownIds = new Set(similar.map((p) => p.id));
  const nearbyOnly = nearbyProducers.filter((p) => !shownIds.has(p.id));
  const showNearby = nearbyOnly.length >= MIN_NEARBY_BUSINESSES;
  if (!showSimilar && !showNearby) return null;
  const fill = showSimilar
    ? nearbyOnly.slice(0, Math.max(0, RAIL_MAX - similar.length))
    : nearbyOnly.slice(0, RAIL_MAX);
  const category = categoryLabel(t, producer.categories?.[0]);
  const cards = [
    ...similar.map((p) => ({ p, referrer: "similar" })),
    ...fill.map((p) => ({ p, referrer: "nearby" })),
  ];

  return (
    <div
      data-testid="other-businesses"
      data-ground="alt"
      className={`mt-12 -mx-4 px-4 py-8 md:mx-0 md:px-6 ${WIDE_PICTURE}`}
    >
      <FadeInSection as="section" {...REVEAL_PRESET}>
        {showSimilar ? (
          <>
            <SectionHeading size="content" className="mb-1">{t("producer.detail.sections.similar.heading")}</SectionHeading>
            {producer.categories?.[0]?.name && (
              <p className="text-sm text-fg-muted mb-4">
                {/* Says only what the row holds: similar is by category, anywhere
                    in the country; the fill is the same town. No distance check,
                    so no «בסביבה». */}
                {fill.length > 0 && producer.city
                  ? t("producer.detail.sections.similar.category_and_city", { category, city: cityLabel(producer.city) })
                  : category}
              </p>
            )}
          </>
        ) : (
          <SectionHeading size="content" className="mb-4">
            {t("producer.detail.sections.nearby.heading")}
          </SectionHeading>
        )}
        <CardRail size="small" data-testid="other-businesses-row">
          {cards.map(({ p, referrer }) => (
            <ProducerCard key={p.id} producer={p} referrer={referrer} statedCategory={showSimilar ? producer.categories?.[0]?.id : undefined} />
          ))}
        </CardRail>
      </FadeInSection>
    </div>
  );
}
