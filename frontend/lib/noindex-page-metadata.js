// @ts-check
/**
 * Module:   noindex-page-metadata
 * Purpose:  One generateMetadata for the pages that stay out of search results
 *           (login, register, password and email pages, favorites, contact):
 *           title, description, link preview, hreflang, robots noindex.
 * Does NOT: serve indexable pages (lib/legal-page-metadata.js, or the page's
 *           own generateMetadata).
 * Related:  lib/seo-page-metadata.js (the indexable twin: its link-preview
 *           title goes through buildEntityTitle, and it sets no robots);
 *           lib/i18n-seo.js, lib/og-site-image.js;
 *           __tests__/NoindexPageMetadata.test.js.
 * History:  MEH-3465 (creation) — seven pages carried a copy of this block.
 */
import { getTranslations } from "next-intl/server";
import { brandNameFor } from "@/lib/constants";
import { buildAlternates, OG_LOCALE } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";

/**
 * @param {string} locale
 * @param {{ namespace: string, path: string, ogUrl?: string }} page
 *   `ogUrl` — the page's own absolute address, for a page people share.
 */
export async function buildNoindexPageMetadata(locale, { namespace, path, ogUrl }) {
  const t = await getTranslations({ locale, namespace });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    // A page-level openGraph REPLACES the layout's (Next.js shallow merge), so
    // siteName / locale / image are repeated here (MEH-3590).
    openGraph: {
      title: t("og_title"),
      description: t("og_description"),
      type: "website",
      ...(ogUrl ? { url: ogUrl } : {}),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images: [siteOgImageUrl(locale)],
    },
    alternates: buildAlternates(path, locale),
    // MEH-641: not indexable, but hreflang preserved for cross-locale signal.
    robots: { index: false, follow: false },
  };
}
