// @ts-check
"use client";

/**
 * Module:   PopularCityChips
 * Purpose:  The four popular-city buttons of the city picker. One copy for the
 *           site: LocationModal (the one city dialog) and the shortcuts in the
 *           filter panel (LocationQuickActions) render this.
 * Does NOT: search for a city (CitySearch.jsx) or ask the device (locate-city.js).
 * Related:  the one-owner guard and the duplicate-components audit of
 *           PR #6619 (job "popular-cities"); frontend/components/CLAUDE.md.
 * History:  MEH-4467 (15/12/2026): the list and the buttons were built twice,
 *           with two looks; the /map copy was a 36px-tall pill.
 */
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import { useCityLabel } from "@/lib/place-names-context";

// City keys → HE values are the API/canonical names (Hebrew). Display labels
// resolve via t(`modals.location.popular_cities.${key}`).
export const POPULAR_CITIES = [
  { key: "tel_aviv", canonical: "תל אביב-יפו" },
  { key: "jerusalem", canonical: "ירושלים" },
  { key: "haifa", canonical: "חיפה" },
  { key: "beersheba", canonical: "באר שבע" },
];

/**
 * @param {{ onPick: (city: string) => void, className?: string, grid?: boolean,
 *   cities?: { key: string | null, canonical: string }[], wrap?: boolean, testId?: string }} props
 *   grid: keep the 2×2 grid at every width. For a dialog too narrow for one
 *   row of four (the filter panel), where a row wraps 3+1.
 *   cities: another list (a feed's own cities, a saved city first); a city
 *   with no key shows its canonical name. wrap: one wrapping row.
 */
export default function PopularCityChips({ onPick, className = "mb-5", grid = false, cities = undefined, wrap = false, testId = undefined }) {
  const t = useTranslations("modals.location");
  const cityLabel = useCityLabel();
  const list = cities ?? POPULAR_CITIES;
  if (!list.length) return null;
  // MEH-910: 2×2 grid on mobile balances the 4 chips; sm:flex is one row.
  // Two beside each other, one when enlarged text would cut a town's name.
  const twoUp = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,max(6.5rem,49%_-_0.25rem)),1fr))]";
  const layout = wrap ? "flex flex-wrap" : grid ? twoUp : `${twoUp} sm:flex sm:flex-wrap`;
  return (
    <div className={`${layout} gap-2 ${className}`} data-testid={testId}>
      {list.map(({ key, canonical }) => (
        <Pressable
          key={canonical}
          type="button"
          onClick={() => onPick(canonical)}
          // 15/12 (Sapir: one look across the site): drawn like every other
          // choice chip in the sheets (PillChoice off), not in the gold accent.
          className="min-h-touch min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-text hover:border-primary/40 focus-ring [overflow-wrap:anywhere]"
        >
          {/* MEH-1430: label wrapped so a future «· N» count can append inside. */}
          <span className="inline-flex items-center gap-1">
            <span>{key ? t(`popular_cities.${key}`) : cityLabel(canonical)}</span>
          </span>
        </Pressable>
      ))}
    </div>
  );
}
