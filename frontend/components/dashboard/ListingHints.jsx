// @ts-check
"use client";

/**
 * Module:   ListingHints
 * Purpose:  Two one-line hints in the forms where a business writes what it
 *           sells. PriceVatHint: the price written is the one the customer
 *           pays, VAT included (Consumer Protection Law, s.17a-17b).
 *           OrganicHint: shown only once the text says «אורגני», a word the
 *           organic-produce law keeps for certified products.
 * Does NOT: block a save, check a certificate, or read a photo.
 * Used by:  ProductsSection, EventForm, ExperienceForm, the group-buy form,
 *           the rescue bag forms, DescriptionCard, OwnerStoryCard
 * Related:  docs/legal/README.md
 * History:  MEH-4467 (creation)
 */
import { useTranslations } from "next-intl";

/** «אורגני», «אורגנית», «אורגניים», and the English word. */
const ORGANIC = /אורגני|organic/i;

/** @param {{ className?: string, show?: boolean }} props `show={false}` where there is no price to write */
export function PriceVatHint({ className = "", show = true }) {
  const t = useTranslations("listing_hints");
  if (!show) return null;
  return <p className={`text-xs text-fg-muted ${className}`} data-testid="price-vat-hint">{t("price_vat")}</p>;
}

/** @param {{ texts: Array<string | null | undefined>, className?: string }} props */
export function OrganicHint({ texts, className = "" }) {
  const t = useTranslations("listing_hints");
  const says = texts.some((x) => ORGANIC.test(x || ""));
  // The region is always mounted: a screen reader announces only a change
  // inside a live region that was already there.
  return (
    <div role="status">
      {says && <p className={`text-xs text-fg-muted ${className}`} data-testid="organic-hint">{t("organic")}</p>}
    </div>
  );
}
