// @ts-check
"use client";

/**
 * Purpose: The row of applied-filter tags on lists and the map, in one fixed order.
 */
import { useChipCopy } from "@/lib/use-chip-copy";
import AppliedFilterPill from "@/components/AppliedFilterPill";
import { LISTING_CHIP_ORDER } from "@/lib/filter-taxonomy";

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
