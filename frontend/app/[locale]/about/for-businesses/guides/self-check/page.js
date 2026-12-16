// @ts-check
/**
 * Module:   guide-self-check
 * Purpose:  /about/for-businesses/guides/self-check — seven free checks of
 *           where a business shows up: Google search and Maps, the same
 *           details everywhere, a complete Google profile, reviews, one
 *           question to ChatGPT, links, and a monthly repeat. The checks a
 *           local-marketing audit runs, in the owner's own hands.
 * Touches:  none.
 * Does NOT: render layout — that lives in GuideArticle. Does not promise a
 *           ranking: Google says nobody can buy or request one.
 * Related:  frontend/lib/owner-guides.js (the guide list, shared with the
 *           dashboard's «מדריכים» card).
 * History:  8/12/2026 (creation; Sapir approved the text). Refs MEH-3429.
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import { MARKET } from "@/lib/site-region"; // MEH-4444: the site's host is the market's
import GuideArticle from "@/components/GuideArticle";
import { buildGuideMetadata } from "@/lib/guide-metadata";
import { buildGuideBlocks } from "@/lib/guide-blocks";
import { BUSINESS_GUIDES, guidePath, SELF_CHECK_WHAT_WE_DO_ID as WHAT_WE_DO_ID } from "@/lib/owner-guides";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  return buildGuideMetadata(locale, {
    namespace: "guides.self_check",
    path: guidePath("self-check"),
  });
}

// Google's own page on local ranking, in Hebrew (Sapir 8/12: link it as the source).
const GOOGLE_LOCAL_RANKING = "https://support.google.com/business/answer/7091?hl=iw";

// Sapir 9/12/2026: each «what we do» line ends with its industry name, linked
// to our own file where one exists, else to the official explainer, and a «?»
// that explains it in a sentence.
const SITE_TERMS = [
  { key: "terms.internal_links", tip: "term_tips.internal_links" },
  { label: "Sitemap", href: `https://${MARKET.siteDomain}/sitemap.xml`, tip: "term_tips.sitemap" },
  { label: "IndexNow", href: "https://www.indexnow.org/", tip: "term_tips.indexnow" },
  {
    label: "Schema.org",
    href: "https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data?hl=he",
    tip: "term_tips.schema",
  },
  { label: "robots.txt", href: `https://${MARKET.siteDomain}/robots.txt`, tip: "term_tips.robots" },
  { label: "llms.txt", href: `https://${MARKET.siteDomain}/llms.txt`, tip: "term_tips.llms" },
  { label: "MCP", href: "https://modelcontextprotocol.io/", tip: "term_tips.mcp" },
];

const BLOCKS_STRUCTURE = [
  // Sapir 9/12/2026: why these checks matter, Google's three signals, first.
  { type: "p", key: "b17" },
  { type: "h3", key: "b0", id: "section-1" },
  { type: "p", key: "b1" },
  { type: "h3", key: "b2", id: "section-2" },
  { type: "p", key: "b3" },
  { type: "h3", key: "b4", id: "section-3" },
  { type: "p", key: "b5" },
  { type: "h3", key: "b6", id: "section-4" },
  { type: "p", key: "b7" },
  { type: "h3", key: "b8", id: "section-5" },
  { type: "p", key: "b9" },
  { type: "h3", key: "b10", id: "section-6" },
  { type: "p", key: "b11" },
  { type: "h3", key: "b12", id: "section-7" },
  { type: "p", key: "b13" },
  // Sapir 9/12/2026 09:03: what the site itself does so a page is found.
  {
    type: "details",
    key: "b15",
    id: WHAT_WE_DO_ID,
    term: { key: "terms.heading", tip: "term_tips.geo" },
    list: { type: "ul", key: "b16", count: 7, terms: SITE_TERMS },
  },
  { type: "link", key: "b14", href: GOOGLE_LOCAL_RANKING },
];

const READ_MINUTES = BUSINESS_GUIDES.find((g) => g.slug === "self-check")?.readMinutes;

export default async function SelfCheckGuidePage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "guides.self_check" });
  return (
    <GuideArticle
      title={t("title")}
      subtitle={t("subtitle")}
      readMinutes={READ_MINUTES}
      blocks={buildGuideBlocks(BLOCKS_STRUCTURE, t)}
      slug="self-check"
    />
  );
}
