// @ts-check
import { setRequestLocale } from "next-intl/server";
import ToolGuide from "@/components/join/ToolGuide";
import { GROUP_BUYS_GUIDE_PATH } from "@/lib/tool-guides";
import { buildSeoPageMetadata } from "@/lib/seo-page-metadata";

/**
 * Module:   join/group-buys/page
 * Purpose:  «איך פותחים קבוצת רכישה דרך מהמקור» — how a business runs a group
 *           buy, for people who are not technical (MEH-4316; copy approved by
 *           Sapir, based on the 18/11 guide re-checked against the code).
 * Does NOT: say «עמלה» or the notice-days line, or link the price list —
 *           the same rule as the bags page (Sapir 4/12), kept on both so the
 *           two read alike. GroupBuysGuidePage.test.jsx holds it.
 * Related:  components/join/ToolGuide.jsx (the layout) ·
 *           docs/features/group-buys.md.
 * History:  MEH-4316 (creation, 2026-12-04).
 *
 * DO NOT link this page from the header or the footer. Entry points: the
 * group_buys row on /join, the dashboard «מדריכים» group, the group-buys
 * screen.
 */

/** Real screens with sample contents, phone width at 2x. */
const SHOTS = {
  hero: { src: "/join/group-buys/hero-vegetables.webp", width: 800, height: 1695 },
  customer_1: { src: "/join/group-buys/customer-1-listed.webp", width: 720, height: 663 },
  customer_2: { src: "/join/group-buys/customer-2-pick-amount.webp", width: 720, height: 1420 },
  customer_3: { src: "/join/group-buys/customer-3-confirmed.webp", width: 720, height: 735 },
  owner: { src: "/join/group-buys/owner-progress.webp", width: 720, height: 635 },
};

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildSeoPageMetadata(locale, { namespace: "seo.group_buys_guide", path: GROUP_BUYS_GUIDE_PATH });
}

export default async function GroupBuysGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <ToolGuide
      locale={locale}
      ns="group_buys_guide"
      testId="group-buys-guide"
      ctaHref="/producer/dashboard/group-buys"
      answers={["cost", "no_goal", "too_many"]}
      customerSteps={3}
      ownerItems={["email", "codes"]}
      setupSteps={5}
      faq={["prepay", "stop", "late_cancel", "no_show", "cancel", "delivery", "receipts"]}
      shots={SHOTS}
    />
  );
}
