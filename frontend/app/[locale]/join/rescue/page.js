// @ts-check
import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import ToolGuide from "@/components/join/ToolGuide";
import { RESCUE_GUIDE_PATH, rescueGuideLive } from "@/lib/tool-guides";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/rescue/page
 * Purpose:  «איך מוכרים סלי הפתעה דרך מהמקור» — how a business sells surprise
 *           bags, for people who are not technical (MEH-4316; copy approved
 *           by Sapir, based on the 18/11 guide re-checked against the code).
 * Does NOT: say «עמלה» or the notice-days line (Sapir 4/12), or link the price
 *           list, which does. RescueGuidePage.test.jsx holds both.
 * Related:  components/join/ToolGuide.jsx (the layout) ·
 *           docs/features/rescue-bags.md.
 * History:  MEH-4316 (creation, 2026-12-04).
 *
 * DO NOT link this page from the header or the footer. Entry points: the
 * rescue_bags row on /join, the dashboard «מדריכים» group, the bags screen.
 */

/** Real screens of the demo bakery, phone width at 2x. */
const SHOTS = {
  hero: { src: "/join/rescue/hero-bakery.webp", width: 800, height: 1250 },
  customer_1: { src: "/join/rescue/customer-1-bag.webp", width: 820, height: 265 },
  customer_2: { src: "/join/rescue/customer-2-price-line.webp", width: 720, height: 560 },
  customer_3: { src: "/join/rescue/customer-3-pickup-number.webp", width: 720, height: 795 },
  owner: { src: "/join/rescue/owner-evening.webp", width: 720, height: 825 },
};

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.rescue_guide", path: RESCUE_GUIDE_PATH });
}

export default async function RescueGuidePage({ params }) {
  // Like the bags dashboard screen: no page while the bags switch is off.
  if (!rescueGuideLive()) notFound();
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <ToolGuide
      locale={locale}
      ns="rescue_guide"
      testId="rescue-guide"
      ctaHref="/producer/dashboard/rescue"
      answers={["cost", "nothing_left", "address"]}
      customerSteps={3}
      ownerItems={["email", "list", "counter"]}
      setupSteps={4}
      handover={["code", "no_show", "leftover"]}
      faq={["buyer_cancel", "cancel", "no_show", "prepay", "receipts"]}
      shots={SHOTS}
    />
  );
}
