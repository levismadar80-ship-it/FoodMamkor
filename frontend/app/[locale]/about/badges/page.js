// @ts-check
/**
 * Module:   about-badges
 * Purpose:  /about/badges — «מה אומרים התגים»: every badge on the site, grouped
 *           by who stands behind it (admin-verified · editorial · self-declared
 *           · system). MEH-2701.
 * Touches:  none (presentation only).
 * Does NOT: own the badge copy — labels and tooltips come from
 *           lib/badges.js BADGE_CONFIG, so a new badge appears here with no
 *           second edit (BadgesExplainer.test.jsx guards it).
 * Related:  frontend/app/[locale]/about/why-local/page.js (same page pattern),
 *           frontend/components/BadgeRow.jsx (hero popovers link here).
 */
import { getTranslations, setRequestLocale } from "next-intl/server";
import BadgesExplainer from "./BadgesExplainer";
import { buildAlternates, buildEntityTitle } from "@/lib/i18n-seo";
import { linkPreview } from "@/lib/share-card-metadata";

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about_badges" });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("meta_title"),
    description: t("meta_description"),
    ...linkPreview({
      title: buildEntityTitle(t("meta_title"), locale),
      description: t("meta_description"),
      path: "/about/badges",
      locale,
      type: "article",
    }),
    alternates: buildAlternates("/about/badges", locale),
  };
}

export default async function AboutBadgesPage({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <BadgesExplainer />;
}
