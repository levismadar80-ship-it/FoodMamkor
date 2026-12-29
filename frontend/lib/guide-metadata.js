// @ts-check
// MEH-3590: one generateMetadata for the three business guides — they were
// three copies, and the share image had to be added to each by hand.
import { getTranslations } from "next-intl/server";
import { buildAlternates, buildEntityTitle } from "@/lib/i18n-seo";
import { linkPreview } from "@/lib/share-card-metadata";

/**
 * @param {string} locale
 * @param {{ namespace: string, path: string }} guide
 */
export async function buildGuideMetadata(locale, { namespace, path }) {
  const [t, tGuides] = await Promise.all([
    getTranslations(namespace),
    getTranslations({ locale, namespace: "guides" }),
  ]);
  const title = t("title");
  // MEH-4459: the card preview alone was 78–95 characters. The shared line
  // follows it only while the whole stays within 160.
  const preview = t("preview");
  const withSuffix = `${preview} ${tGuides("meta_suffix")}`;
  const description = withSuffix.length <= 160 ? withSuffix : preview;
  return {
    // MEH-2853: plain title — the layout template `%s | <brand>` adds the brand.
    title,
    description,
    ...linkPreview({
      title: buildEntityTitle(title, locale),
      description,
      path,
      locale,
      type: "article",
    }),
    alternates: buildAlternates(path, locale),
  };
}
