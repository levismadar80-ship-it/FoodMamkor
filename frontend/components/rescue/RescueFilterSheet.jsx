// @ts-check
"use client";

/**
 * Module:   RescueFilterSheet
 * Purpose:  What the /rescue «סינון» panel holds, inside the FilterSheet of
 *           every list page: pickup day and pickup hours as one choice each, kosher and vegan as
 *           selection buttons (the kinds of bag stand on the page's row,
 *           RescueList), and on a phone the sort. The button that opens it is
 *           in the header's bar, as on every list page (Sapir 26/12).
 * Does NOT: filter or count (lib/rescue-filters.js), or hold the choice
 *           (RescueList owns it). An option that would leave no bag is not
 *           shown (dropZeroChips, MEH-3128); a picked one always stays.
 * Related:  components/FilterSheet.jsx (the panel) ·
 *           components/ui/PillChoice.jsx · components/FilterOption.jsx.
 * History:  rescue-filters (creation, 04/12/2026; replaced the chip row).
 *           27/12/2026 (Sapir): pickup hours.
 */

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  Bread,
  Carrot,
  Cheese,
  ForkKnife,
} from "@phosphor-icons/react";
import FilterOption from "@/components/FilterOption";
import FilterSheetSection from "@/components/FilterSheetSection";
import ListLoadError from "@/components/ui/ListLoadError";
import PillChoice from "@/components/ui/PillChoice";
import { dropZeroChips } from "@/lib/chip-gate";
import { chipIcon } from "@/lib/chip-icons";
import { optionalChunk } from "@/lib/optional-chunk";
import { PICKUP_HOURS, RESCUE_FILTERS, pickOne } from "@/lib/rescue-filters";
import { toggleInSet } from "@/lib/toggle-in-set";

const FilterSheet = dynamic(optionalChunk(() => import("@/components/FilterSheet"), "FilterSheet"));

export const TYPE_ICONS = {
  meal: ForkKnife,
  bakery: Bread,
  deli: Cheese,
  produce: Carrot,
};
const DAY_KEYS = ["today", "tomorrow"];
const HOUR_KEYS = PICKUP_HOURS.map((range) => range.key);
// The two-column option grid of the shared sheet (components/FilterSheet.jsx GRID).
const OPTION_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(5.5rem,49%_-_0.25rem)),1fr))] gap-2";
const DIET_KEYS = ["kosher", "vegan"];

/** The kinds of bag on the row under the header; the rest stays in the sheet
 * (Sapir 26/12: the row answers «which kind?», as on every list page). */
export const BAG_TYPE_KEYS = RESCUE_FILTERS.filter((f) => f.group === "type").map((f) => f.key);

/** One name for each option, both inside the sheet and on applied tags. */
export function useRescueFilterLabel() {
  const t = useTranslations("rescue.list.filters");
  const tDay = useTranslations("events.list");
  const tAxes = useTranslations("filter_axes");
  const tChips = useTranslations("map_category_chips");
  return (/** @type {string} */ key) => {
    if (key === "today") return tDay("when_today");
    if (key === "tomorrow") return tDay("when_tomorrow");
    if (key === "vegan") return tAxes("vegan_all.label");
    if (key === "produce") return tChips("produce");
    const hours = PICKUP_HOURS.find((range) => range.key === key);
    // Isolated, so «12:00–16:00» reads from the early hour in Hebrew too
    // (as pickupTimes in lib/rescue.js).
    if (hours?.from && hours.until) return `\u2066${hours.from}–${hours.until}\u2069`;
    if (hours) return hours.until ? t("hours_until", { until: hours.until }) : t("hours_from", { from: hours.from ?? "" });
    return t(key);
  };
}

/** @param {{ keys: string[], counts: Record<string, number>, active: Set<string> }} args */
export function shownKeys({ keys, counts, active }) {
  return dropZeroChips({
    chips: keys.map((key) => ({ key })),
    counts,
    active: [...active],
  }).map((c) => c.key);
}

/** The day, hour and diet choices that match a bag (or are picked): what the panel holds.
 * @param {Record<string, number>} counts @param {Set<string>} active */
export function rescueSheetKeys(counts, active) {
  const dayKeys = shownKeys({ keys: DAY_KEYS, counts, active });
  // One day only (every bag is today's) is the same as «הכל»: no day group.
  const days = dayKeys.length > 1 || DAY_KEYS.some((key) => active.has(key)) ? dayKeys : [];
  // Hours: only when picking one would leave some bag out. Two bags at the
  // same hour have nothing to choose between.
  const hourKeys = shownKeys({ keys: HOUR_KEYS, counts, active });
  const narrows = hourKeys.length > 1 && hourKeys.some((key) => counts[key] < counts.any_hours);
  const hours = narrows || HOUR_KEYS.some((key) => active.has(key)) ? hourKeys : [];
  return { days, hours, diets: shownKeys({ keys: DIET_KEYS, counts, active }) };
}

/**
 * @param {{ counts: Record<string, number>, active: Set<string>, resultCount: number | null,
 *   onChange: (next: Set<string>) => void, onClose: () => void, onClear: () => void,
 *   sort?: import("react").ReactNode, failed?: boolean, onRetry: () => void }} props
 */
export default function RescueFilterSheet({ counts, active, resultCount, onChange, onClose, onClear, sort = null, failed = false, onRetry }) {
  const t = useTranslations("rescue.list.filters");
  const tList = useTranslations("rescue.list");
  const label = useRescueFilterLabel();
  const { days, hours, diets } = rescueSheetKeys(counts, active);
  const toggle = (/** @type {string} */ key) => onChange(toggleInSet(active, key));
  const day = DAY_KEYS.find((key) => active.has(key)) || "all";
  const hour = HOUR_KEYS.find((key) => active.has(key)) || "all";

  return (
    <FilterSheet open onClose={onClose} onClearAll={onClear} resultCount={resultCount} resultKind="bags"
      chipState={{}} data-chip-gate="none: the bags have their own choices, gated by shownKeys" chips={[]} onToggleChip={() => {}}
      beforeGroups={<div data-testid="rescue-filters-sheet">
        {failed && <ListLoadError inline message={tList("failed")} onRetry={onRetry} testId="rescue-filter-load-error" />}
        {sort}
        {days.length > 0 && (
          <FilterSheetSection title={t("group_day")}>
            <PillChoice
              hideLabel
              label={t("group_day")}
              value={day}
              options={[
                { value: "all", label: t("all") },
                ...days.map((key) => ({ value: key, label: label(key) })),
              ]}
              onChange={(v) => onChange(pickOne(active, "day", v))}
              testId="rescue-filters-day"
            />
          </FilterSheetSection>
        )}

        {hours.length > 0 && (
          <FilterSheetSection title={t("group_hours")}>
            <PillChoice
              hideLabel
              label={t("group_hours")}
              value={hour}
              options={[
                { value: "all", label: t("all") },
                ...hours.map((key) => ({ value: key, label: label(key) })),
              ]}
              onChange={(v) => onChange(pickOne(active, "hours", v))}
              testId="rescue-filters-hours"
            />
          </FilterSheetSection>
        )}

        {diets.length > 0 && (
          <FilterSheetSection title={t("group_diet")}>
            <div className={OPTION_GRID}>
              {diets.map((key) => (
                <FilterOption key={key} label={label(key)} active={active.has(key)} onToggle={() => toggle(key)}
                  icon={chipIcon(key)} testId={`rescue-filters-${key}`} describedBy={key === "kosher" ? "rescue-kosher-note" : undefined} />
              ))}
            </div>
            {diets.includes("kosher") && (
              <p id="rescue-kosher-note" className="text-xs text-fg-muted">{t("kosher_note")}</p>
            )}
          </FilterSheetSection>
        )}
      </div>} />
  );
}
