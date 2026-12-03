// @ts-check
/**
 * Module:   guide-delivery-days
 * Purpose:  /about/for-businesses/guides/delivery-days — pickup points,
 *           delivery zones, the hours of each, what customers see, the day
 *           sheet and the WhatsApp-only path (MEH-4203, delivery days stage 3e).
 *           Copy read cold by five business types and revised (3/12/2026);
 *           approved under Sapir's standing go for this work.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle. Does not state the
 *           staff limit: it is the orders guide's number (lib/orders-guide.js).
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card), lib/guide-dashboard-links.js.
 * History:  MEH-4203 (creation).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { BUSINESS_GUIDES, guidePath } from "@/lib/owner-guides";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.delivery_days",
    path: guidePath("delivery-days"),
  });
}

const BLOCKS_STRUCTURE = [
  { type: "h3", key: "b0" },
  { type: "ul", key: "b1", count: 5 },
  { type: "h3", key: "b2" },
  { type: "ol", key: "b3", count: 3 },
  { type: "p", key: "b4" },
  { type: "h3", key: "b5" },
  { type: "p", key: "b6" },
  { type: "p", key: "b7" },
  { type: "h3", key: "b8" },
  { type: "p", key: "b9" },
  { type: "ol", key: "b10", count: 3 },
  { type: "p", key: "b11" },
  { type: "h3", key: "b12" },
  { type: "ul", key: "b13", count: 4 },
  { type: "h3", key: "b14" },
  { type: "p", key: "b15" },
  { type: "ol", key: "b16", count: 3 },
  { type: "h3", key: "b17" },
  { type: "ul", key: "b18", count: 4 },
  { type: "h3", key: "b19" },
  { type: "ul", key: "b20", count: 2 },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "delivery-days")?.readMinutes;

export default async function DeliveryDaysGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.delivery_days" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="delivery-days"
    />
  );
}
