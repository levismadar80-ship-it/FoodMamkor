// @ts-check
"use client";
/**
 * Module:   LandingSort
 * Purpose:  «מיון» on the home page and on a category, diet or holiday page: a picked order opens the
 *           business list with this page's choice, in that order.
 * Does NOT: order anything here; /producers owns the order.
 * Related:  LandingCityButton.jsx (the same way out for the city and «סינון»).
 * History:  MEH-4821 (Sapir 31/12/2026: sort beside the view switch, not in «סינון»).
 */
import { useRouter } from "@/i18n/navigation";
import DiscoverySort from "@/components/DiscoverySort";
import { sortOnArrival } from "@/lib/mobile-discovery-toolbar";
import { SORT_DEFAULT, SORT_DISTANCE } from "@/lib/producers-sort";

/** @param {{ filterQuery: string, ratingEnabled?: boolean, testId?: string }} props */
export default function LandingSort({ filterQuery, ratingEnabled, testId = "landing-sort" }) {
  const router = useRouter();
  return (
    <DiscoverySort testId={testId} value={SORT_DEFAULT} distanceValue={SORT_DISTANCE} ratingEnabled={ratingEnabled}
      onChange={(sort) => {
        sortOnArrival("/producers", sort);
        router.push(filterQuery ? `/producers?${filterQuery}` : "/producers");
      }} />
  );
}
