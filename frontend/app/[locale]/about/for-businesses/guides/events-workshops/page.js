// @ts-check
/**
 * Module:   guide-events-workshops
 * Purpose:  /about/for-businesses/guides/events-workshops — how to publish a
 *           workshop or an event: event vs experience, what to fill, the
 *           three schedule shapes, review, cancelling a date.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  8/12/2026 (creation; owner cold read found no guide for hosts
 *           who sell no products; Sapir approved the text). Refs MEH-4423.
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
    namespace: "guides.events_workshops",
    path: guidePath("events-workshops"),
  });
}

const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 5 },
  { type: "details", key: "s1", list: { type: "ul", key: "s2", count: 3 } },
  { type: "details", key: "s3", list: { type: "ul", key: "s4", count: 3 } },
  { type: "details", key: "s5", list: { type: "ul", key: "s6", count: 4 } },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "events-workshops")?.readMinutes;

export default async function EventsWorkshopsGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.events_workshops" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="events-workshops"
    />
  );
}
