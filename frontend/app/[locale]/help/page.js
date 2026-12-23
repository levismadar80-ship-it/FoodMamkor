// @ts-check
/**
 * Module:   help
 * Purpose:  /help — one page that answers questions of customers and of
 *           businesses, with a search over all of them and over the business
 *           guides (Etsy's help splits the same way: buying, selling, search).
 * Touches:  nothing; every text is read from the FAQ that owns it.
 * Does NOT: emit FAQPage JSON-LD. Each question's markup stays on the page
 *           that owns it (/about, /about/for-businesses, the hubs); a second
 *           copy here would compete with it.
 * Related:  lib/help-topics.js (what is listed) · HelpClient.jsx (search, rows).
 * History:  Refs MEH-4467 (creation; Sapir 23/12/2026).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import HelpClient from "./HelpClient";
import { businessHelp, customerHelp } from "@/lib/help-topics";
import { indexGuideCards } from "@/lib/owner-guides";
import { pricingCopyValuesToday } from "@/lib/pricing-today";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, buildEntityTitle, OG_LOCALE, urlForLocalePath } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "seo.help" });
  const title = buildEntityTitle(t("title"), locale);
  return {
    title: t("title"),
    description: t("description"),
    openGraph: {
      title,
      description: t("description"),
      type: "website",
      url: urlForLocalePath("/help", locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    twitter: { card: "summary_large_image", title, description: t("description"), images: [siteOgImageUrl(locale)] },
    alternates: buildAlternates("/help", locale),
  };
}

export default async function HelpPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale });
  const values = await pricingCopyValuesToday();
  /** @param {import("@/lib/help-topics").HelpGroup[]} groups */
  const read = (groups) => groups.map((g) => ({
    key: g.key,
    title: t(g.title),
    topics: g.topics.map(({ id, q, a, link }) => ({
      id,
      question: t(q),
      answer: t(a, values),
      words: t.has(`help.words.${id}`) ? t(`help.words.${id}`) : "",
      link: link ? { href: link.href, label: t(link.label) } : null,
    })),
  }));
  const guides = indexGuideCards().flatMap((group) => group.cards.map((c) => ({
    id: c.slug,
    href: c.href,
    title: t(c.title),
    preview: t(c.preview),
  })));
  return (
    <HelpClient
      customers={read(customerHelp())}
      business={read(businessHelp())}
      guides={guides}
      guidesTitle={t("dashboard.producer.guides.heading")}
    />
  );
}
