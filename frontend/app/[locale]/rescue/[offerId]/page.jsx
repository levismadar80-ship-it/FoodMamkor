// @ts-check
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { buildUntranslatedEntityMeta } from "@/lib/i18n-seo";
import { rescueBagsEnabled } from "@/lib/rescue";
import RescueOfferPage from "./RescueOfferPage";

// @next-codemod-ignore Cache Components adoption: this segment temporarily allows blocking.
// Remove this opt-out after verifying the segment passes validation without it.
// See: https://nextjs.org/docs/app/guides/migrating-to-cache-components
export const instant = false;

/**
 * Route:    /rescue/[offerId]
 * Purpose:  One surprise bag's own page (MEH-3586): everything a buyer needs
 *           before reserving — price against worth, pickup window, address and
 *           map, what is usually inside, allergens, how pickup works, the
 *           cancellation rule — and the reserve button.
 * Does NOT: exist while the pilot is off (notFound(), like /rescue), and is
 *           not indexed: a bag lives for one day, so a search result would
 *           point at a bag that is gone by the time anyone clicks it.
 *           Fetches the bag in the browser, because what the page shows after
 *           reserving depends on who is signed in.
 * Related:  backend/app/routers/rescue.py get_offer, lib/use-rescue-reservation.js
 * History:  MEH-3586 (creation) · MEH-4605 (self canonical)
 */
export async function generateMetadata({ params }) {
  const { locale, offerId } = await params;
  const t = await getTranslations({ locale, namespace: "rescue" });
  // MEH-4605: without its own alternates the page inherited the layout's
  // canonical (the home page) — every bag declared itself a copy of /. Its
  // own URL now, as the other detail pages do. Canonical only, no hreflang
  // pair: a bag's text is the business's Hebrew, so /en is not a translation
  // of it (MEH-3638) — and the page is noindex anyway.
  const { alternates } = buildUntranslatedEntityMeta(`/rescue/${offerId}`, locale);
  return {
    title: t("section.title"),
    description: t("page.description"),
    robots: { index: false, follow: true },
    alternates,
  };
}

export default async function RescueOfferRoute({ params }) {
  const { locale, offerId } = await params;
  setRequestLocale(locale);
  if (!rescueBagsEnabled()) notFound();
  return <RescueOfferPage offerId={offerId} />;
}
