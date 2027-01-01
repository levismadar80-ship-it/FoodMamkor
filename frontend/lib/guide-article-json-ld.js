// @ts-check
/**
 * Module:   guide-article-json-ld
 * Purpose:  The Article data a guide for business owners gives search engines.
 * Does NOT: escape it for the page (lib/seo.js serializeJsonLd does).
 * Related:  components/GuideArticle.jsx, which prints it.
 * History:  MEH-4467 (creation).
 */
import { BRAND_NAME } from "@/lib/constants";
import { SITE_URL } from "@/lib/seo";
import { knownLocale, languageOf, LOCALES } from "../i18n/languages";

/**
 * Article data of one guide for business owners. No dates: the guides carry
 * none, and Google lists them as recommended, not required.
 * @param {{ title: string, description?: string, url: string, locale: string }} args
 */
export function buildGuideArticleJsonLd({ title, description, url, locale }) {
  const organization = { "@id": `${SITE_URL}#organization`, "@type": "Organization", name: BRAND_NAME, url: SITE_URL };
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    "@id": `${url}#article`,
    headline: title,
    description: description || undefined,
    inLanguage: languageOf(locale).dateTag,
    mainEntityOfPage: url,
    author: organization,
    publisher: organization,
  };
}
