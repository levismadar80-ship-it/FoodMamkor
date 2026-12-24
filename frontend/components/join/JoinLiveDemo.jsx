// @ts-check
/**
 * Module:   JoinLiveDemo
 * Purpose:  On /join/tools (on /join until 22/12), one real product card an owner can tap, the one a
 *           shopper meets in search results, filled with sample data marked
 *           «עסק לדוגמה». Seeing the button work says more than a screenshot
 *           (QuickFood review, 21/12/2026).
 * Touches:  nothing. In `demo` mode the card writes no cart and links nowhere.
 * Does NOT: show a real business or a real price (the strip of real
 *           businesses is RecentBusinesses.jsx).
 * Related:  components/SearchProductCard.jsx · app/[locale]/join/tools/page.js
 * History:  MEH-4619 (creation, 21/12/2026).
 */

import { getTranslations } from "next-intl/server";
import SearchProductCard from "@/components/SearchProductCard";
import SectionHeading from "@/components/ui/SectionHeading";

// A sample bottle: a fixed price with no unit, so «הוספה» shows (can_add).
// The photo is the site's own (about page), so the card is not a grey box.
const SAMPLE_PRICE = 85;
const SAMPLE_IMAGE = "https://res.cloudinary.com/dfzpscjks/image/upload/v1781214483/about/olive-oil.jpg";
const SAMPLE_ID = "join-demo";

export default async function JoinLiveDemo() {
  const t = await getTranslations("join");
  const card = {
    id: SAMPLE_ID,
    name: t("demo.product_name"),
    image_url: SAMPLE_IMAGE,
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
    <section className="grid items-center gap-x-14 gap-y-8 md:grid-cols-2" data-testid="join-live-demo">
      <div>
        <p className="mb-2 text-sm font-medium text-fg-muted">{t("demo.eyebrow")}</p>
        <SectionHeading className="mb-3 text-balance">{t("demo.heading")}</SectionHeading>
        <p className="max-w-xl leading-relaxed text-text/85">{t("demo.body")}</p>
      </div>
      <div className="mx-auto w-full max-w-56">
        <SearchProductCard card={card} demo />
      </div>
    </section>
  );
}
