// @ts-check
"use client";

/**
 * Module:   AllergenSection
 * Purpose:  «אלרגנים» on an offer page: what THIS business declares, or — when
 *           it declared nothing — a line that says so and tells the buyer to
 *           ask. One block for the group buy and the rescue bag (MEH-3610,
 *           Sapir 21/11: «למה יש אלרגנים בסלים ולא בקבוצות רכישה?»).
 * Does NOT: decide the list (the server normalises it, app/allergens.py) or
 *           claim «no allergens» by itself: null and an empty list read the same
 *           way, as «not declared» (MEH-2752), unless the business said so.
 * Related:  app/[locale]/rescue/[offerId]/RescueOfferDetails.jsx (the block
 *           this was taken from, MEH-3586)
 * History:  MEH-3610 (creation)
 *
 * `askAtPickup` (MEH-3823, the rescue bag): a fixed «ask at pickup» line under
 * whatever was declared, as Too Good To Go shows on every bag. A surprise bag's
 * contents change daily, so a declaration is never the whole answer.
 * `beforeSignup` (MEH-4467, a workshop): the moment to ask is the sign-up, not a pickup.
 *
 * `declared` is the offer itself: a single item made from a product carries all
 * the product says (may_contain, no_allergens, MEH-4821), the others only `allergens`.
 *
 * @param {{ declared: { allergens?: string[] | null, may_contain?: string[] | null, gluten_detail?: string | null, nuts_detail?: string | null, no_allergens?: boolean }, headingId: string, testId?: string, askAtPickup?: boolean, beforeSignup?: boolean }} props
 */
import { useTranslations } from "next-intl";
import { Warning } from "@phosphor-icons/react";
import SectionHeading from "@/components/ui/SectionHeading";
import { allergenNames } from "@/lib/allergens";

export default function AllergenSection({ declared, headingId, testId, askAtPickup = false, beforeSignup = false }) {
  // The copy lives with the bag (rescue.section.*) and is not bag-specific;
  // one set of words for both offers. Labels are the product sheet's
  // vocabulary (MEH-2662), so no two surfaces name an allergen differently.
  const t = useTranslations("rescue.section");
  const tProducts = useTranslations("settings.products.form");
  /** @param {string[] | null | undefined} codes */
  const names = (codes) => allergenNames(codes, declared, (code) => tProducts(`allergen_${code}`));
  const contains = names(declared.allergens);
  const mayContain = names(declared.may_contain);
  const said = [
    contains && t("allergens_declared", { list: contains }),
    mayContain && tProducts("may_contain_line", { list: mayContain }),
    declared.no_allergens && tProducts("no_allergens_line"),
  ].filter(Boolean);
  return (
    <section aria-labelledby={headingId} data-testid={testId}>
      <SectionHeading size="content" id={headingId} className="mb-3">{t("allergens_title")}</SectionHeading>
      <p className="flex items-start gap-2 text-base text-text">
        <Warning aria-hidden="true" size={20} className="text-gold-deep shrink-0 mt-0.5" />
        {said.length ? (
          <span data-testid={testId && `${testId}-declared`}>
            {said.map((line) => <span key={line} className="block">{line}</span>)}
          </span>
        ) : (
          <span data-testid={testId && `${testId}-none`}>
            {t(askAtPickup ? "allergens_undeclared_short" : beforeSignup ? "allergens_undeclared_signup" : "allergens_undeclared")}
          </span>
        )}
      </p>
      {askAtPickup && (
        <p className="mt-2 text-sm text-fg-muted" data-testid={testId && `${testId}-ask`}>
          {t("allergens_ask")}
        </p>
      )}
    </section>
  );
}
