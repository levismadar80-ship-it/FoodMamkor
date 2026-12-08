// @ts-check
/**
 * Module:   guide-asking-for-reviews
 * Purpose:  /about/for-businesses/guides/asking-for-reviews — the fourth
 *           business guide: why the first reviews matter, when to ask, how to
 *           send the review link (RequestReviewCard), a sample message.
 *           Copy approved word for word by Sapir 29/11/2026.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  frontend/components/producer/RequestReviewCard.jsx (links here),
 *           frontend/lib/owner-guides.js (the guide list).
 * History:  29/11/2026 (creation). Refs MEH-3429.
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { BUSINESS_GUIDES, REVIEWS_GUIDE_PATH } from "@/lib/owner-guides";
import { REVIEWS_STUDY_URL } from "@/lib/outside-sources";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.asking_for_reviews",
    path: REVIEWS_GUIDE_PATH,
  });
}

const BLOCKS_STRUCTURE = [
  { type: "h3", key: "b0" },
  { type: "p", key: "b1" },
  // MEH-4459: the study the 3.7× figure comes from.
  { type: "link", key: "b1_source", href: REVIEWS_STUDY_URL },
  { type: "h3", key: "b2" },
  { type: "ul", key: "b3", count: 3 },
  { type: "h3", key: "b4" },
  { type: "ol", key: "b5", count: 2 },
  { type: "h3", key: "b6" },
  { type: "blockquote", key: "b7" },
  { type: "h3", key: "b8" },
  { type: "ul", key: "b9", count: 3 },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "asking-for-reviews")?.readMinutes;

export default async function AskingForReviewsGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.asking_for_reviews" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="asking-for-reviews"
    />
  );
}
