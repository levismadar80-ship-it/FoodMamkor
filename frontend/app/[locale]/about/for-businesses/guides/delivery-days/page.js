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
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "h3", key: "s0" },
  { type: "ul", key: "s1", count: 5 },
  { type: "h3", key: "s2", id: "section-1" },
  { type: "ol", key: "s3", count: 3 },
  { type: "details", key: "s4", list: { type: "p", key: "s5" } },
  { type: "h3", key: "s6", id: "section-2" },
  { type: "ol", key: "s7", count: 2 },
  { type: "details", key: "s8", list: { type: "p", key: "s9" } },
  { type: "h3", key: "s10", id: "section-3" },
  { type: "p", key: "s11" },
  { type: "ol", key: "s12", count: 4 },
  { type: "details", key: "s13", list: { type: "p", key: "s14" } },
  { type: "h3", key: "s15", id: "section-4" },
  { type: "p", key: "s16" },
  { type: "details", key: "s17", list: { type: "ul", key: "s18", count: 3 } },
  { type: "h3", key: "s19", id: "section-5" },
  { type: "p", key: "s20" },
  { type: "ol", key: "s21", count: 3 },
  { type: "h3", key: "s22", id: "section-6" },
  { type: "ul", key: "s23", count: 4 },
  { type: "details", key: "s26", list: { type: "p", key: "s27" } }, // MEH-4232
  { type: "h3", key: "s24", id: "section-7" },
  { type: "ul", key: "s25", count: 2 },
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
