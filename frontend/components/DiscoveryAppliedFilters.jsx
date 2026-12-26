// @ts-check
"use client";

/**
 * Purpose: The row of applied-filter tags on lists and the map, in one fixed order.
 */
import { useChipCopy } from "@/lib/use-chip-copy";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { SupervisorFilterNote } from "@/components/KashrutSupervision";
import { FILTER_AXES, LISTING_CHIP_ORDER } from "@/lib/filter-taxonomy";

const canonicalOrder = new Map(LISTING_CHIP_ORDER.map((key, position) => [key, position]));

/** The same applied-filter anatomy, order, labels and remove action in discovery.
 * Every discovery surface uses the compact visual treatment over a full tap target.
 * Selection, fetching and navigation continue to belong to each list or map.
 */
export default function DiscoveryAppliedFilters({ chips, onRemove, pillTestId, classForChip = undefined }) {
  const withChipCopy = useChipCopy();
  const unique = [...new Map(chips.map((chip) => [chip.key, chip])).values()];
  unique.sort((a, b) => (canonicalOrder.get(a.key) ?? Infinity) - (canonicalOrder.get(b.key) ?? Infinity));
  return unique.map(withChipCopy).map((chip) => (
    <AppliedFilterPill key={chip.key} filterKey={chip.key} label={chip.label}
      testId={pillTestId(chip.key)} onRemove={() => onRemove(chip.key)}
      className={classForChip?.(chip.key)} />
  ));
}

/** MEH-4467: «מי משגיח» also finds businesses with no rabbinate certificate.
 * Said on its own line: the caller puts it last in the row.
 * @param {{ applied: { key: string }[] }} props */
export function AppliedFiltersNote({ applied }) {
  const supervised = applied.some((chip) => FILTER_AXES[chip.key]?.group === "supervisor");
  return supervised ? <SupervisorFilterNote className="basis-full" /> : null;
}
