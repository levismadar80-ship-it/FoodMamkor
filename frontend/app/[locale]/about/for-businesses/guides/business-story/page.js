// @ts-check
/**
 * Module:   guide-business-story
 * Purpose:  /about/for-businesses/guides/business-story — Guide 1 of 3
 *           linked from the MEH-539 Day-2 onboarding email. Content
 *           approved 16-May-2026 (Drive folder
 *           19yWq0iuNgxr59JHRGUV5KPGTh0LpMzKE — guide-01-business-story.md).
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  backend/app/services/onboarding_followup.py:78 (Email 2's
 *           link target).
 * History:  MEH-539 (creation, 2026-05-16) — Phase 2D of MEH-615.
 *           MEH-475 PR-C4b/chunk-5 (i18n, 2026-05-20) — BLOCKS wired to
 *           `guides.business_story.*` namespace; HE verbatim from source.
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.business_story",
    path: "/about/for-businesses/guides/business-story",
  });
}

const BLOCKS_STRUCTURE = [
  { type: "p", key: "b0" },
  { type: "p", key: "b1" },
  { type: "p", key: "b2" },
  { type: "hr" },
  { type: "h3", key: "b4" },
  { type: "p", key: "b5" },
  { type: "p", key: "b6" },
  { type: "p", key: "b7" },
  { type: "hr" },
  { type: "h3", key: "b9" },
  { type: "p", key: "b10" },
  { type: "p", key: "b11" },
  { type: "p", key: "b12" },
  { type: "ul", key: "b13", count: 3 },
  { type: "p", key: "b14" },
  { type: "p", key: "b15" },
  { type: "p", key: "b16" },
  { type: "p", key: "b17" },
  { type: "ul", key: "b18", count: 3 },
  { type: "p", key: "b19" },
  { type: "p", key: "b20" },
  { type: "p", key: "b21" },
  { type: "p", key: "b22" },
  { type: "p", key: "b23" },
  { type: "hr" },
  { type: "h3", key: "b25" },
  { type: "callout", key: "b26" },
  { type: "p", key: "b27" },
  { type: "blockquote", key: "b28" },
  { type: "p", key: "b29" },
  { type: "ul", key: "b30", count: 4 },
  { type: "p", key: "b31" },
  { type: "blockquote", key: "b32" },
  { type: "p", key: "b33" },
  { type: "ul", key: "b34", count: 5 },
  { type: "hr" },
  { type: "h3", key: "b36" },
  { type: "p", key: "b37" },
  { type: "p", key: "b38" },
  { type: "p", key: "b39" },
  { type: "p", key: "b40" },
  { type: "p", key: "b41" },
  { type: "p", key: "b42" },
  { type: "p", key: "b43" },
  { type: "p", key: "b44" },
  { type: "p", key: "b45" },
  { type: "p", key: "b46" },
  { type: "hr" },
  { type: "h3", key: "b48" },
  { type: "ul", key: "b49", count: 5 },
  { type: "hr" },
  { type: "h3", key: "b51" },
  { type: "p", key: "b52" },
  { type: "p", key: "b53" },
];

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function BusinessStoryGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.business_story" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={4}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="business-story"
    />
  );
}
