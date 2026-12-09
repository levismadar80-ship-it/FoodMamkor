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
  { type: "h3", key: "b0" },
  { type: "ul", key: "b1", count: 2 },
  { type: "p", key: "b2" },
  { type: "h3", key: "b3" },
  { type: "ol", key: "b4", count: 6 },
  { type: "p", key: "b11" },
  { type: "h3", key: "b5" },
  { type: "ul", key: "b6", count: 3 },
  { type: "h3", key: "b7" },
  { type: "p", key: "b8" },
  { type: "h3", key: "b9" },
  { type: "p", key: "b10" },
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
