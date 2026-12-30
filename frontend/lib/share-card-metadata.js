// @ts-check
/**
 * Module:   share-card-metadata
 * Purpose:  The Open Graph and X blocks of a page: the same picture and words
 *           in both, and the page's own address. linkPreview for a page of the
 *           site, shareCardMetadata for one entry (a workshop, a group buy).
 * Does NOT: choose the picture or the words; the page does.
 * Related:  lib/seo.js (ogImage, clampDescription), lib/i18n-seo.js.
 * History:  MEH-4467 (creation).
 */
import { brandNameFor } from "@/lib/constants";
import { buildEntityTitle, OG_LOCALE, urlForLocalePath } from "@/lib/i18n-seo";
import { siteOgImageUrl } from "@/lib/og-site-image";

/**
 * A page's own `openGraph` replaces the layout's whole object, and a page with
 * no `twitter` or no `url` shows X the site's card and tells a crawler nothing
 * of its address (MEH-740, MEH-1060). So the two blocks are written here, whole.
 * @param {{ title: string, description: string, path: string, locale: string, type?: "website" | "article" }} page
 *   `title` already with the brand (buildEntityTitle): no template reaches it.
 */
export function linkPreview({ title, description, path, locale, type = "website" }) {
  const images = [siteOgImageUrl(locale)];
  return {
    openGraph: {
      title,
      description,
      type,
      url: urlForLocalePath(path, locale),
      siteName: brandNameFor(locale),
      locale: OG_LOCALE[locale],
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/**
 * Without its own `twitter` block X shows the layout's site card (MEH-1062).
 * @param {{ name: string, description: string, image: string, url: string, locale: string }} card
 */
export function shareCardMetadata({ name, description, image, url, locale }) {
  const images = [image];
  return {
    openGraph: { type: "article", url, siteName: brandNameFor(locale), locale: OG_LOCALE[locale], images },
    twitter: { card: "summary_large_image", title: buildEntityTitle(name, locale), description, images },
  };
}
