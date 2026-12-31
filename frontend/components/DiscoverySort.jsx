// @ts-check
"use client";

/**
 * Module:   DiscoverySort
 * Purpose:  The one «מיון» control of the business lists (/producers and /map):
 *           the same options, in the same order, with the same words. Below
 *           lg (1024px), where «סינון» is a sheet, both pages put it at the
 *           top of that sheet (Sapir 15/12, «להסיר את השורה»); from lg up it
 *           stands beside the result count.
 * Does NOT: hold the choice, sort anything, or ask for a location. The page
 *           passes value and handler.
 * Related:  components/ui/SortSelect.jsx (the face) ·
 *           scripts/checks/discovery-bar-guard.sh (a page may not build its own) ·
 *           e2e/flows/76-discovery-bar-parity.spec.ts (compares the two pages).
 * History:  MEH-3080 22/12: the map kept a «מיון» pill above its list after
 *           /producers had moved it into the sheet; each page wrote its own
 *           options, in a different order.
 */
import { useState } from "react";
import { useTranslations } from "next-intl";
import FilterSheetSection from "@/components/FilterSheetSection";
import PillChoice from "@/components/ui/PillChoice";
import SortSelect from "@/components/ui/SortSelect";

/**
 * @param {{
 *   value: string, onChange: (value: string) => void, testId: string,
 *   distanceValue: string, ratingEnabled?: boolean, pending?: boolean,
 *   inSheet?: boolean, besideProducts?: boolean, className?: string, textClassName?: string,
 * }} props
 * `distanceValue`: each page's own state name for «מרחק» (`distance` / `nearest`).
 * `besideProducts`: the sheet sorts products too, so the title says what this one sorts.
 */
export default function DiscoverySort({ value, onChange, testId, distanceValue, ratingEnabled = false,
  pending = false, inSheet = false, besideProducts = false, className = "", textClassName = "" }) {
  const t = useTranslations("producers.sort");
  // The sheet mounts this when it opens and keeps the orders it opened with:
  // the map learns whether «rating» is offered only when its businesses come,
  // and a fourth pill then opened a second row under the visitor's finger
  // (52px, CLS 0.158 on /map). It is there at the next opening.
  const [ratingAtOpen] = useState(ratingEnabled);
  const offersRating = ratingEnabled && (!inSheet || ratingAtOpen || value === "rating");
  // MEH-2014 / MEH-2616: «מרחק» is never disabled; picking it without a known
  // place asks for one. MEH-1864: rating only once enough businesses carry a review.
  const options = [
    { value: "daily", label: t("daily") },
    { value: "newest", label: t("newest") },
    ...(offersRating ? [{ value: "rating", label: t("top_rated") }] : []),
    { value: distanceValue, label: t("distance") },
  ];
  // In the sheet the orders stand in the open (22/12): there are at most
  // four, and a list hidden behind a small caret was the panel's weakest line
  // (Baymard: fewer than five options are shown, not dropped down).
  if (inSheet) return (
    <FilterSheetSection title={t(besideProducts ? "aria_label" : "short_label")}>
      <div aria-busy={pending || undefined} className={pending ? "opacity-60" : ""}>
        <PillChoice hideLabel label={t("aria_label")} value={value} options={options} testId={testId}
          onChange={(next) => { if (!pending) onChange(next); }} />
      </div>
    </FilterSheetSection>
  );
  return (
    <SortSelect label={t("label")} className={className} textClassName={textClassName}
      value={value} onChange={(event) => onChange(event.target.value)} disabled={pending} aria-busy={pending || undefined}
      aria-label={t("aria_label")} data-testid={testId}>
      {options.map((option) => (
        <option key={option.value} value={option.value}
          data-testid={option.value === distanceValue ? `${testId}-distance` : undefined}>{option.label}</option>
      ))}
    </SortSelect>
  );
}
