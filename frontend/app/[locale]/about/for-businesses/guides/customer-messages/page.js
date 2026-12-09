// @ts-check
/**
 * Module:   guide-customer-messages
 * Purpose:  /about/for-businesses/guides/customer-messages — Guide 3 of 3
 *           linked from the MEH-539 Day-10 onboarding email. Content
 *           approved 16-May-2026 (Drive folder
 *           19yWq0iuNgxr59JHRGUV5KPGTh0LpMzKE — guide-03-customer-messages.md).
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  backend/app/services/onboarding_followup.py:157 (Email 4's
 *           link target).
 * History:  MEH-539 (creation, 2026-05-16) — Phase 2D of MEH-615.
 *           MEH-475 PR-C4b/chunk-5 (i18n, 2026-05-20) — BLOCKS wired to
 *           `guides.customer_messages.*` namespace; HE verbatim from source.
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

// 9/12/2026: one source for the reading time, the guide list (it fed the
// dashboard 2 while this page said 6).
const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "customer-messages")?.readMinutes;

// MEH-476 PR 3b2: per-page hreflang via buildAlternates; og:locale per locale.
export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.customer_messages",
    path: "/about/for-businesses/guides/customer-messages",
  });
}

const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 6 },
  { type: "details", key: "s1", list: { type: "p", key: "s2" } },
  { type: "details", key: "s3", list: { type: "p", key: "s4" } },
  { type: "details", key: "s5", list: { type: "ul", key: "s6", count: 4 } },
  { type: "h3", key: "s7" },
  { type: "p", key: "s8" },
  { type: "h3", key: "s9" },
  { type: "p", key: "s10" },
];

// MEH-476 PR 3b2: async + setRequestLocale + getTranslations enables ● SSG.
export default async function CustomerMessagesGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.customer_messages" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="customer-messages"
    />
  );
}
