// @ts-check
"use client";

/**
 * Module:   RescueFilterSheet
 * Purpose:  The /rescue filters as one «סינון» button and a panel, the way
 *           Too Good To Go and SpareEat do it (Sapir 04/12/2026): pickup day
 *           as one choice, kosher, vegan and bag type as selection buttons,
 *           then «ניקוי הכל» and «הצגת N סלים». Results update as she taps;
 *           the button only closes the panel.
 * Does NOT: filter or count (lib/rescue-filters.js), or hold the choice
 *           (RescueList owns it). An option that would leave no bag is not
 *           shown (dropZeroChips, MEH-3128); a picked one always stays.
 * Related:  components/FilterSheet.jsx (the panel) ·
 *           components/ui/PillChoice.jsx · components/FilterOption.jsx.
 * History:  rescue-filters (creation, 04/12/2026; replaced the chip row).
 *           27/12/2026 (Sapir: «למה הם לא בנויים על אותם רכיבים»): the panel
 *           is the shared FilterSheet, as on /events and /group-buys, instead
 *           of its own Dialog with another header, footer and colours.
 */

import { useState } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  Bread,
  Carrot,
  Cheese,
  Faders,
  ForkKnife,
} from "@phosphor-icons/react";
import FilterOption from "@/components/FilterOption";
import FilterSheetSection from "@/components/FilterSheetSection";
import Pressable from "@/components/ui/Pressable";
import { FILTER_TRIGGER_CLASS } from "@/components/ui/discovery-chip";
import ListLoadError from "@/components/ui/ListLoadError";
import PillChoice from "@/components/ui/PillChoice";
import { dropZeroChips } from "@/lib/chip-gate";
import { PICKUP_HOURS, RESCUE_FILTERS, pickOne } from "@/lib/rescue-filters";
import { optionalChunk } from "@/lib/optional-chunk";
import { chipIcon } from "@/lib/chip-icons";

// Loaded on the first open, as on /events: the list paints without it.
const FilterSheet = dynamic(optionalChunk(() => import("@/components/FilterSheet"), "FilterSheet"));

const TYPE_ICONS = {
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
function shownKeys({ keys, counts, active }) {
  return dropZeroChips({
    chips: keys.map((key) => ({ key })),
    counts,
    active: [...active],
  }).map((c) => c.key);
}

/**
 * @param {{ counts: Record<string, number>, active: Set<string>, resultCount: number,
 *   onChange: (next: Set<string>) => void,
 *   mobile?: { open: boolean, onClose: () => void,
 *     city: import("react").ReactNode, sort: import("react").ReactNode,
 *     onClear: () => void, loading: boolean, failed: boolean, onRetry: () => void } }} props
 */
export default function RescueFilterSheet({
  counts,
  active,
  resultCount,
  onChange,
  mobile,
}) {
  const t = useTranslations("rescue.list.filters");
  const tList = useTranslations("rescue.list");
  // Labels another screen already owns are read from there, not copied
  // (messages-hygiene-guard): the shared filter sheet, the day chips of the
  // events list, the vegan axis and the produce category chip.
  const tSheet = useTranslations("filters.sheet");
  const label = useRescueFilterLabel();
  const [open, setOpen] = useState(false);
  const dayKeys = shownKeys({ keys: DAY_KEYS, counts, active });
  // One day only (every bag is today's) is the same as «הכל»: no day group.
  const days =
    dayKeys.length > 1 || DAY_KEYS.some((key) => active.has(key))
      ? dayKeys
      : [];
  // Hours: only when picking one would leave some bag out. Two bags at the
  // same hour have nothing to choose between.
  const hourKeys = shownKeys({ keys: HOUR_KEYS, counts, active });
  const hours =
    HOUR_KEYS.some((key) => active.has(key)) ||
    (hourKeys.length > 1 && hourKeys.some((key) => counts[key] < counts.any_hours))
      ? hourKeys
      : [];
  const diets = shownKeys({ keys: DIET_KEYS, counts, active });
  const types = shownKeys({
    keys: RESCUE_FILTERS.filter((f) => f.group === "type").map((f) => f.key),
    counts,
    active,
  });
  // A panel with one lonely option says nothing: below two, no button at all.
  if (!mobile && days.length + hours.length + diets.length + types.length < 2 && active.size === 0)
    return null;
  const toggle = (/** @type {string} */ key) => {
    const next = new Set(active);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  const day = DAY_KEYS.find((key) => active.has(key)) || "all";
  const hour = HOUR_KEYS.find((key) => active.has(key)) || "all";
  const close = mobile ? mobile.onClose : () => setOpen(false);
  const isOpen = mobile ? mobile.open : open;
  // While the list loads the count is unknown: the shared sheet then says
  // «הצגת התוצאות» without a number, as on the other hub tabs.
  const count = mobile?.loading || mobile?.failed ? null : resultCount;

  const groups = (
    <>
      {mobile?.city}
      {mobile?.failed && <ListLoadError inline message={tList("failed")} onRetry={mobile.onRetry} testId="rescue-filter-load-error" />}
      {mobile?.sort}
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

      {types.length > 0 && (
        <FilterSheetSection title={t("group_type")}>
          <div className={OPTION_GRID}>
            {types.map((key) => {
              const Icon = TYPE_ICONS[/** @type {keyof typeof TYPE_ICONS} */ (key)];
              return (
                <FilterOption key={key} label={label(key)} active={active.has(key)} onToggle={() => toggle(key)}
                  icon={Icon ? <Icon size={18} /> : null} testId={`rescue-filters-${key}`} />
              );
            })}
          </div>
        </FilterSheetSection>
      )}
    </>
  );

  return (
    <>
      {/* The same «סינון» trigger as the events and business lists' desktop
          row (FILTER_TRIGGER_CLASS); the panel opens under it from lg. */}
      {!mobile && (
        <Pressable
          type="button"
          onClick={(event) => { event.currentTarget.focus(); setOpen((v) => !v); }}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-controls="filter-sheet-panel"
          data-testid="rescue-filters"
          className={FILTER_TRIGGER_CLASS}
        >
          <Faders size={16} aria-hidden="true" />
          {tSheet("title")}
          {active.size > 0 && <span className="numeric" data-testid="rescue-filters-count">{` · ${active.size}`}</span>}
        </Pressable>
      )}

      {/* One filter sheet for every hub tab (components/FilterSheet.jsx):
          its handle, title, close, padding and footer. The bag groups are
          passed in as `beforeGroups`, as /events and /group-buys pass theirs. */}
      {isOpen && (
        <FilterSheet
          open
          onClose={close}
          chipState={{}}
          data-chip-gate="none: the bag sheet has no business facet chips; its options are gated by dropZeroChips above"
          chips={[]}
          onToggleChip={() => {}}
          resultCount={count}
          resultKind="bags" align="start"
          onClearAll={mobile ? mobile.onClear : () => onChange(new Set())}
          beforeGroups={groups}
        />
      )}
    </>
  );
}
