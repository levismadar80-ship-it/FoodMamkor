// @ts-check
/**
 * Module:   seo-page-metadata
 * Purpose:  generateMetadata for a static page whose copy lives in an
 *           `seo.<page>` block (title, description, og_title,
 *           og_description). MEH-3981: /join/orders would have been the
 *           third hand-written copy of this block; /join and /join/pricing
 *           use it too.
 * Related:  lib/guide-metadata.js (the same shape for the business guides).
 */
import { getTranslations } from "next-intl/server";
import { buildAlternates, buildEntityTitle } from "@/lib/i18n-seo";
import { linkPreview } from "@/lib/share-card-metadata";

/**
 * @param {string} locale
 * @param {{ namespace: string, path: string }} page
 */
export async function buildSeoPageMetadata(locale, { namespace, path }) {
  const t = await getTranslations({ locale, namespace });
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title: t("title"),
    description: t("description"),
    ...linkPreview({
      title: buildEntityTitle(t("og_title"), locale),
      description: t("og_description"),
      path,
      locale,
    }),
    alternates: buildAlternates(path, locale),
  };
}
