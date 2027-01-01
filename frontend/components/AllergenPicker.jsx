// @ts-check
"use client";

/**
 * Module:   AllergenPicker
 * Purpose:  The allergen chips a business ticks for what it sells: one
 *           toggle per code, in the canonical order. One picker for the
 *           rescue bag and the group buy (MEH-3610).
 * Does NOT: decide what an empty choice means — the caller sends it, and the
 *           server stores nothing ticked as NULL, «not declared», never as
 *           «contains none» (backend/app/allergens.py, MEH-2752).
 * Related:  lib/allergens.js (codes, toggleAllergen) · the product sheet's
 *           labels (settings.products.form.allergen_*, MEH-2662)
 * History:  MEH-3610 (taken out of components/dashboard/RescueTab.jsx, MEH-2752)
 *
 * @param {{ value: string[], onChange: (next: string[]) => void, labelledBy: string, testId: string, groupTestId: string }} props
 */
import { useTranslations } from "next-intl";
import { allergenOptions } from "@/lib/allergen-icons";
import { ALLERGEN_CODES, toggleAllergen } from "@/lib/allergens";
import ToggleChips from "@/components/ui/ToggleChips";

export default function AllergenPicker({ value, onChange, labelledBy, testId, groupTestId }) {
  const tProducts = useTranslations("settings.products.form");
  return (
    <div data-testid={groupTestId}>
      <ToggleChips
        tiles
        labelledBy={labelledBy}
        testIdPrefix={testId}
        value={value}
        onToggle={(code) => onChange(toggleAllergen(value, code))}
        options={allergenOptions(ALLERGEN_CODES, (code) => tProducts(`allergen_${code}`))}
      />
    </div>
  );
}
