// @ts-check
"use client";

/**
 * Module:   MenuRowAllergens
 * Purpose:  The allergens a row's own name and description mention, offered
 *           unticked on the menu review screen (MEH-4590). What the owner
 *           ticks goes out as the product's allergens.
 * Does NOT: tick for her, or say anything when no word matched: a product
 *           with no offer is not «no allergens» (that box is in the product
 *           form).
 * Related:  lib/allergen-suggest.js · components/MenuReviewRow.jsx.
 * History:  MEH-4590 (creation).
 */

import { useTranslations } from "next-intl";
import ToggleChips from "@/components/ui/ToggleChips";
import { allergenOptions } from "@/lib/allergen-icons";
import { suggestAllergens } from "@/lib/allergen-suggest";
import { toggleAllergen } from "@/lib/allergens";

/** @param {{ name: string, description: string }} row */
const offeredFor = (row) => suggestAllergens(`${row.name}, ${row.description}`);

/**
 * What was ticked and is still offered: an edit that takes «פיסטוק» out of
 * the text takes its chip, and with it the tick she can no longer see.
 * @param {{ name: string, description: string, allergens?: string[] }} row
 */
export const tickedAllergens = (row) => offeredFor(row).filter((code) => row.allergens?.includes(code));

/**
 * @param {{ row: { key: string, name: string, description: string, allergens?: string[] },
 *   onChange: (allergens: string[]) => void }} props
 */
export default function MenuRowAllergens({ row, onChange }) {
  const t = useTranslations("settings.products.menu_import");
  const tForm = useTranslations("settings.products.form");
  const offered = offeredFor(row);
  if (offered.length === 0) return null;
  const id = `${row.key}-allergens`;
  return (
    <div data-testid="menu-row-allergens">
      <p id={id} className="mb-1 text-xs font-medium text-fg-muted">{t("allergens_found")}</p>
      <ToggleChips tiles labelledBy={id} describedBy={`${id}-hint`} testIdPrefix={`menu-allergen-${row.key}`}
        value={row.allergens ?? []} options={allergenOptions(offered, (c) => tForm(`allergen_${c}`))}
        onToggle={(c) => onChange(toggleAllergen(row.allergens, c))} />
      <p id={`${id}-hint`} className="mt-1 text-xs text-fg-muted">{t("allergens_hint")}</p>
    </div>
  );
}
