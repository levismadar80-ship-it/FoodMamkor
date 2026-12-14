// @ts-check
/**
 * Module:   guide-product-photography
 * Purpose:  /about/for-businesses/guides/product-photography — Guide 2 of 3
 *           linked from the MEH-539 Day-5 onboarding email. Content
 *           approved 16-May-2026 (Drive folder
 *           19yWq0iuNgxr59JHRGUV5KPGTh0LpMzKE — guide-02-product-photography.md).
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  backend/app/services/onboarding_followup.py:117 (Email 3's
 *           link target).
 * History:  MEH-539 (creation, 2026-05-16) — Phase 2D of MEH-615.
 *           MEH-475 PR-C4b/chunk-5 (i18n, 2026-05-20) — BLOCKS wired to
 *           `guides.product_photography.*` namespace; HE verbatim from source.
 *           29/11/2026: replaced by the short version (Sapir approved).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { BUSINESS_GUIDES } from "@/lib/owner-guides";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "product-photography")?.readMinutes;

// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.product_photography",
    path: "/about/for-businesses/guides/product-photography",
  });
}

// 29/11/2026: the short version Sapir approved word for word (was 65
// blocks, ~1,900 words). b12-b14 keep the free photo-review offer as it was.
const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 6 },
  { type: "details", key: "s1", list: { type: "ul", key: "s2", count: 4 } },
  { type: "details", key: "s3", list: { type: "p", key: "s4" } },
  { type: "h3", key: "s5" },
  { type: "p", key: "s6" },
];

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function ProductPhotographyGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.product_photography" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="product-photography"
    />
  );
}
