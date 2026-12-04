// @ts-check
"use client";

/**
 * Module:   RescueFilterRow
 * Purpose:  The /rescue chip row under the city field (Sapir 04/12/2026,
 *           placement א): היום · מחר · כשר · טבעוני · bag type. A chip is
 *           drawn only when tapping it would still show a bag.
 * Does NOT: filter or count — lib/rescue-filters.js does, RescueList owns
 *           the selection.
 * Related:  components/ChipScrollRow.jsx (the shared row, as on /events);
 *           lib/chip-gate.js `dropZeroChips` (MEH-3128).
 * History:  rescue-filters (creation, 04/12/2026)
 */

import { useTranslations } from "next-intl";
import ChipScrollRow from "@/components/ChipScrollRow";
import { dropZeroChips } from "@/lib/chip-gate";
import { RESCUE_FILTERS } from "@/lib/rescue-filters";

/** Fewer than this many chips besides «הכל» and the row says nothing. */
const MIN_CHIPS = 2;

/**
 * @param {{ counts: Record<string, number>, active: Set<string>, onToggle: (key: string) => void }} props
 */
export default function RescueFilterRow({ counts, active, onToggle }) {
  const t = useTranslations("rescue.list.filters");
  const chips = [
    { key: "all", label: t("all") },
    ...RESCUE_FILTERS.map((f) => ({ key: f.key, label: t(f.key) })),
  ];
  const gatedChips = dropZeroChips({ chips, counts, active: [...active], keep: ["all"] });
  if (gatedChips.length - 1 < MIN_CHIPS && active.size === 0) return null;
  return (
    <div data-testid="rescue-filters">
      <ChipScrollRow
        variant="category"
        chips={gatedChips}
        activeKeys={active.size ? active : new Set(["all"])}
        onChipClick={onToggle}
      />
    </div>
  );
}
