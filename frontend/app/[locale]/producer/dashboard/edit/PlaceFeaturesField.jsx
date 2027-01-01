"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/PlaceFeaturesField
 * Purpose:  The owner ticks what a visitor finds at one of her places
 *           (seating, takeaway, accessibility…), inside the location form.
 * Does NOT: save (the location form sends it with the rest of the row) or hold
 *           the list (backend app.constants.PLACE_FEATURES, read here from
 *           lib/server-constants.json).
 * Related:  LocationsEditor.jsx (mounts it for an exact place),
 *           components/ui/ToggleChips.jsx (the chips),
 *           components/public/PlaceFeaturesLine.jsx (the page line).
 * History:  MEH-4478 (creation).
 */

import { useId } from "react";
import { useTranslations } from "next-intl";
import ToggleChips from "@/components/ui/ToggleChips";
import { PLACE_ICONS, iconOptions } from "@/lib/choice-icons";
import SHARED from "@/lib/server-constants.json";

/** The closed list, in display order (the server's). */
export const PLACE_FEATURES = /** @type {string[]} */ (SHARED.place_features);

/** @param {{ value: string[], onChange: (next: string[]) => void }} props */
export default function PlaceFeaturesField({ value, onChange }) {
  const t = useTranslations("place_features");
  const id = useId();
  /** @param {string} key */
  const toggle = (key) => {
    const next = value.includes(key) ? value.filter((k) => k !== key) : [...value, key];
    // Kept in the list's order, as the server stores it.
    onChange(PLACE_FEATURES.filter((k) => next.includes(k)));
  };
  return (
    <div data-testid="place-features" className="space-y-2">
      <p id={`${id}-label`} className="text-sm font-medium text-text">{t("field_label")}</p>
      {/* MEH-1539: where it appears, as helper text. */}
      <p id={`${id}-helper`} className="text-xs text-fg-muted">{t("field_helper")}</p>
      <ToggleChips
        tiles
        labelledBy={`${id}-label`}
        describedBy={`${id}-helper`}
        options={iconOptions(PLACE_FEATURES, PLACE_ICONS, (key) => t(`items.${key}`))}
        value={value}
        onToggle={toggle}
        testIdPrefix="place-feature"
      />
    </div>
  );
}
