// @ts-check
import { getTranslations } from "next-intl/server";
import SearchProductCard from "@/components/SearchProductCard";
import SectionHeading from "@/components/ui/SectionHeading";

/**
 * Module:   JoinLiveDemo
 * Purpose:  On /join, one real product card an owner can tap, the one a
 *           shopper meets in search results, filled with sample data marked
 *           «עסק לדוגמה». Seeing the button work says more than a screenshot
 *           (QuickFood review, 21/12/2026).
 * Touches:  nothing. In `demo` mode the card writes no cart and links nowhere.
 * Does NOT: show a real business or a real price (the strip of real
 *           businesses is RecentBusinesses.jsx).
 * Related:  components/SearchProductCard.jsx · app/[locale]/join/page.js
 * History:  MEH-4619 (creation, 21/12/2026).
 */

// A sample loaf: a fixed price with no unit, so «הוספה לעגלה» shows (can_add).
const SAMPLE_PRICE = 32;
const SAMPLE_ID = "join-demo";

export default async function JoinLiveDemo() {
  const t = await getTranslations("join");
  const card = {
    id: SAMPLE_ID,
    name: t("demo.product_name"),
    image_url: null,
    producer_id: SAMPLE_ID,
    producer_slug: null,
    producer_name: t("features.sample_label"),
    producer_city: t("demo.product_city"),
    price_min: SAMPLE_PRICE,
    price_max: SAMPLE_PRICE,
    price_unit: null,
    can_add: true,
  };
  return (
    <section className="mb-14 sm:mb-20" data-testid="join-live-demo">
      <p className="text-sm font-medium text-fg-muted text-center mb-2">{t("demo.eyebrow")}</p>
      <SectionHeading className="text-center mb-3">{t("demo.heading")}</SectionHeading>
      <p className="text-text/85 leading-relaxed text-center max-w-xl mx-auto mb-6">{t("demo.body")}</p>
      <div className="mx-auto w-48">
        <SearchProductCard card={card} demo demoAddedText={t("demo.added")} />
      </div>
    </section>
  );
}
