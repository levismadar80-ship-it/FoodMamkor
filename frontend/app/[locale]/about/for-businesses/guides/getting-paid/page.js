// @ts-check
/**
 * Module:   guide-getting-paid
 * Purpose:  /about/for-businesses/guides/getting-paid — how customers pay the
 *           business directly: the payment card, the optional pay-ahead link,
 *           marking paid, the reminder, and where the fee rules live.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle. Does not state fee
 *           numbers: those live in the terms (section 11) and /pricing.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  8/12/2026 (creation; owner cold read, Sapir approved the text).
 *           Refs MEH-4423.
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
    namespace: "guides.getting_paid",
    path: guidePath("getting-paid"),
  });
}

const BLOCKS_STRUCTURE = [
  { type: "h3", key: "b0" },
  { type: "p", key: "b1" },
  { type: "h3", key: "b2" },
  { type: "p", key: "b3" },
  { type: "h3", key: "b4" },
  { type: "p", key: "b5" },
  { type: "ul", key: "b6", count: 3 },
  { type: "p", key: "b7" },
  { type: "h3", key: "b8" },
  { type: "p", key: "b9" },
  { type: "h3", key: "b10" },
  { type: "p", key: "b11" },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "getting-paid")?.readMinutes;

export default async function GettingPaidGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.getting_paid" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="getting-paid"
    />
  );
}
