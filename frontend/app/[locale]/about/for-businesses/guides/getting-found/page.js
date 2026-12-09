// @ts-check
/**
 * Module:   guide-getting-found
 * Purpose:  /about/for-businesses/guides/getting-found — the Google profile tool, the vanity link and QR card (dashboard «שיתוף»), and a weekly look at «תובנות».
 *           Copy approved by Sapir 1/12/2026 («מאשרת את כל מה שאמרת»).
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  1/12/2026 (creation). Refs MEH-3429.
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
    namespace: "guides.getting_found",
    path: guidePath("getting-found"),
  });
}

const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 5 },
  { type: "details", key: "s1", list: { type: "p", key: "s2" } },
  { type: "p", key: "b10" },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "getting-found")?.readMinutes;

export default async function GettingFoundGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.getting_found" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="getting-found"
    />
  );
}
