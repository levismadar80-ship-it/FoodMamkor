"use client";
// @ts-check

/**
 * Module:   producer/dashboard/edit/cards/CuisineStylesField
 * Purpose:  The owner's «סגנון מטבח» choice: up to 3 styles from the closed
 *           list, saved on each tap.
 * Does NOT: decide who sees it (CategoriesCard mounts it only for a business
 *           in a cooked-food category) or hold the list (lib/filter-taxonomy.js
 *           CUISINE_STYLE_CODES, mirrored from backend app/cuisine_styles.py).
 * Related:  CategoriesCard.jsx (mounts it), KashrutKitchenField.jsx (the same
 *           save-on-change shape), components/ui/ToggleChips.jsx (the chips),
 *           filter-taxonomy.js
 *           CUISINE_AXES (the filter that reads the saved list).
 * History:  MEH-4368 (chunk B).
 */

import { useState } from "react";
import { useTranslations } from "next-intl";
import { useInstantProfileSave } from "@/lib/use-instant-profile-save";
import InstantSaveStatus from "@/components/ui/InstantSaveStatus";
import ToggleChips from "@/components/ui/ToggleChips";
import SmallTitle from "@/components/ui/SmallTitle";
import { CUISINE_STYLE_CODES, MAX_CUISINE_STYLES } from "@/lib/filter-taxonomy";

/** @param {{ profile: any, onSave?: (patch: object) => void }} props */
export default function CuisineStylesField({ profile, onSave = () => {} }) {
  const t = useTranslations("dashboard.producer.categories");
  const tChrome = useTranslations("dashboard.producer.pricing");
  const tStyle = useTranslations("cuisine.styles"); // same words as the filter
  const tSheet = useTranslations("filters.sheet"); // the group heading in «סינון», one string
  const [value, setValue] = useState(
    /** @type {string[]} */ (Array.isArray(profile?.cuisine_styles) ? profile.cuisine_styles : []),
  );
  const [atLimit, setAtLimit] = useState(false);
  const { saving, saved, errorMsg, save } = useInstantProfileSave(onSave, tChrome("save_error"));

  /** @param {string} code */
  const toggle = (code) => {
    if (saving) return;
    const on = value.includes(code);
    if (!on && value.length >= MAX_CUISINE_STYLES) {
      // A fourth tap changes nothing and says why (approved copy, MEH-4368).
      setAtLimit(true);
      return;
    }
    setAtLimit(false);
    const prev = value;
    const next = on ? value.filter((c) => c !== code) : [...value, code];
    setValue(next);
    save({ cuisine_styles: next }, () => setValue(prev));
  };

  return (
    <div data-testid="cuisine-styles" className="mt-5 space-y-2">
      <SmallTitle id="cuisine-styles-label">{tSheet("group_cuisine")}</SmallTitle>
      {/* MEH-1539: the "where it appears" line as helper text. */}
      <p id="cuisine-styles-helper" className="text-xs text-fg-muted">{t("cuisine_helper")}</p>
      <ToggleChips
        labelledBy="cuisine-styles-label"
        describedBy="cuisine-styles-helper"
        options={CUISINE_STYLE_CODES.map((code) => ({ value: code, label: tStyle(code) }))}
        value={value}
        onToggle={toggle}
        testIdPrefix="cuisine-style"
        busy={saving}
      />
      {atLimit && (
        <p role="status" data-testid="cuisine-styles-limit" className="text-xs text-fg-muted">
          {t("cuisine_limit")}
        </p>
      )}
      <InstantSaveStatus saved={saved} savedText={tChrome("saved")} errorMsg={errorMsg} />
    </div>
  );
}
