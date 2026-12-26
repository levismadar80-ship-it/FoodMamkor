// @ts-check
/**
 * Module:   not-found-metadata
 * Purpose:  Title and robots for an address a page knows does not exist, so it
 *           is not left with the layout's home title and «index, follow».
 * Does NOT: send the 404 status; the page's notFound() does that.
 * Related:  app/[locale]/not-found.js (the screen, same heading).
 * History:  MEH-4467 (skills sweep 24/12, finding 27).
 */
import { getTranslations } from "next-intl/server";

/** @param {string} locale */
export async function notFoundMetadata(locale) {
  const t = await getTranslations({ locale, namespace: "errors.not_found" });
  return { title: t("heading"), robots: { index: false, follow: false } };
}
