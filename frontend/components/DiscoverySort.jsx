// @ts-check
"use client";

/**
 * Module:   DiscoverySort
 * Purpose:  The one «מיון» control of the business lists (/producers and /map):
 *           the same options, in the same order, with the same words. Below
 *           md it shares one pill with the view switch, above that it stands
 *           beside the result count (BusinessListBar.jsx). It is not in «סינון»:
 *           that takes businesses off the list, this only orders them.
 * Does NOT: hold the choice, sort anything, or ask for a location. The page
 *           passes value and handler.
 * Related:  components/ui/SortSelect.jsx (the face) ·
 *           scripts/checks/discovery-bar-guard.sh (a page may not build its own) ·
 *           e2e/flows/76-discovery-bar-parity.spec.ts (compares the two pages).
 * History:  MEH-3080 22/12: the map kept a «מיון» pill above its list after
 *           /producers had moved it into the sheet; each page wrote its own
 *           options, in a different order. 31/12 (Sapir): out of the sheet,
 *           where it had been since 15/12, and beside the view switch.
 */
import { useTranslations } from "next-intl";
import SortSelect from "@/components/ui/SortSelect";

/**
 * @param {{
 *   value: string, onChange: (value: string) => void, testId: string,
 *   distanceValue: string, ratingEnabled?: boolean, pending?: boolean,
 *   className?: string, textClassName?: string,
 * }} props
 * `distanceValue`: each page's own state name for «מרחק» (`distance` / `nearest`).
 */
export default function DiscoverySort({ value, onChange, testId, distanceValue, ratingEnabled = false,
  pending = false, className = "", textClassName = "" }) {
  const t = useTranslations("producers.sort");
  // MEH-2014 / MEH-2616: «מרחק» is never disabled; picking it without a known
  // place asks for one. MEH-1864: rating only once enough businesses carry a review.
  const options = [
    { value: "daily", label: t("daily") },
    { value: "newest", label: t("newest") },
    ...(ratingEnabled ? [{ value: "rating", label: t("top_rated") }] : []),
    { value: distanceValue, label: t("distance") },
  ];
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
