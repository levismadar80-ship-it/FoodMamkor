// @ts-check
"use client";
/**
 * Module:   HomeFilterPanel
 * Purpose:  «סינון» of home and of the map, and home's place panel: the shared
 *           FilterSheet with the day and the place inside it, in one file that
 *           loads when it is opened.
 * Does NOT: decide which choices are offered, or keep any state.
 * Related:  HomeProducersGrid.jsx and map/components/FilterChipsBar.jsx (open it), components/FilterSheet.jsx,
 *           e2e/flows/60-first-load-js-budget.spec.ts.
 * History:  MEH-4467 (home was the last list that shipped the panel's code up front).
 */
import DiscoveryLocationFilters from "@/components/DiscoveryLocationFilters";
import FilterSheet from "@/components/FilterSheet";
import OrderDateRow from "@/components/OrderDateRow";

/**
 * @param {{
 *   place: import("react").ComponentProps<typeof DiscoveryLocationFilters> | null,
 *   placeFirst: boolean, placeDetails?: import("react").ReactNode, day: string | null, onDay: (day: string) => void,
 * } & import("react").ComponentProps<typeof FilterSheet>} props `day` null: no «מתי?» in this panel. `placeDetails`: under the place, when it is first.
 */
export default function HomeFilterPanel({ place, placeFirst, placeDetails = null, day, onDay, ...sheet }) {
  const where = place && <DiscoveryLocationFilters {...place} />;
  return (
    <FilterSheet
      {...sheet}
      beforeGroups={placeFirst && <>{where}{placeDetails}</>}
      serviceExtra={!placeFirst && where}
      whenExtra={day !== null && <OrderDateRow value={day} onChange={onDay} showTitle={false} />}
    />
  );
}
