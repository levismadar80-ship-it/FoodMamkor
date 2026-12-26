// @ts-check
/**
 * Module:   share-card-metadata
 * Purpose:  The Open Graph and X blocks of one entry's page (a workshop, a
 *           group buy): the same picture and words in both.
 * Does NOT: choose the picture or the words; the page does.
 * Related:  lib/seo.js (ogImage, clampDescription), lib/i18n-seo.js.
 * History:  MEH-4467 (creation).
 */
import { buildEntityTitle, OG_LOCALE } from "@/lib/i18n-seo";

/**
 * Without its own `twitter` block X shows the layout's site card (MEH-1062).
 * @param {{ name: string, description: string, image: string, locale: string }} card
 */
export function shareCardMetadata({ name, description, image, locale }) {
  const images = [image];
  return {
    openGraph: { type: "article", locale: OG_LOCALE[locale], images },
    twitter: { card: "summary_large_image", title: buildEntityTitle(name, locale), description, images },
  };
}
