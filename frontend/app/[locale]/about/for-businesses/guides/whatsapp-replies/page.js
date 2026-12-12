// @ts-check
/**
 * Module:   guide-whatsapp-replies
 * Purpose:  /about/for-businesses/guides/whatsapp-replies — the three free
 *           WhatsApp Business tools (greeting, away message, quick replies)
 *           with ready-made texts to copy.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  7/12/2026 (creation, item 2 of the business-services research;
 *           Sapir approved building it). MEH-4405.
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
    namespace: "guides.whatsapp_replies",
    path: guidePath("whatsapp-replies"),
  });
}

// WhatsApp's help center page shows in the reader's language where it has one.
const WA_HELP_QUICK_REPLIES = "https://faq.whatsapp.com/1791149784551042";
const WA_FIRST_IMPRESSION = "https://whatsappbusiness.com/resources/resource-library/strong-first-impression-whatsapp-business-app/";

const BLOCKS_STRUCTURE = [
  // 9/12/2026: steps first, depth in closed sections (Google / Mozilla / Zendesk help-article shape).
  { type: "ol", key: "s0", count: 5 },
  { type: "h3", key: "s1" },
  { type: "blockquote", key: "s2" },
  { type: "h3", key: "s3" },
  { type: "blockquote", key: "s4" },
  { type: "h3", key: "s5" },
  { type: "ul", key: "s6", count: 7 },
  { type: "details", key: "s7", list: { type: "p", key: "s8" } },
  { type: "p", key: "s9" },
  { type: "link", key: "s10", href: WA_HELP_QUICK_REPLIES },
  { type: "link", key: "s11", href: WA_FIRST_IMPRESSION },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "whatsapp-replies")?.readMinutes;

export default async function WhatsAppRepliesGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.whatsapp_replies" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="whatsapp-replies"
    />
  );
}
