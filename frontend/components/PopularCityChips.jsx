// @ts-check
"use client";

/**
 * Module:   PopularCityChips
 * Purpose:  The four popular-city buttons of a city picker. One copy for the
 *           site: LocationModal (home, «שינוי עיר») and the /map delivery
 *           city picker both render this.
 * Does NOT: search for a city (CitySearch.jsx) or ask the device (locate-city.js).
 * Related:  the one-owner guard and the duplicate-components audit of
 *           PR #6619 (job "popular-cities"); frontend/components/CLAUDE.md.
 * History:  MEH-4467 (15/12/2026): the list and the buttons were built twice,
 *           with two looks; the /map copy was a 36px-tall pill.
 */
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";

// City keys → HE values are the API/canonical names (Hebrew). Display labels
// resolve via t(`modals.location.popular_cities.${key}`).
export const POPULAR_CITIES = [
  { key: "tel_aviv", canonical: "תל אביב-יפו" },
  { key: "jerusalem", canonical: "ירושלים" },
  { key: "haifa", canonical: "חיפה" },
  { key: "beersheba", canonical: "באר שבע" },
];

/**
 * @param {{ onPick: (city: string) => void, className?: string, grid?: boolean }} props
 *   grid: keep the 2×2 grid at every width. For a dialog too narrow for one
 *   row of four (the /map picker, 336px inside), where a row wraps 3+1.
 */
export default function PopularCityChips({ onPick, className = "mb-5", grid = false }) {
  const t = useTranslations("modals.location");
  // MEH-910: 2×2 grid on mobile balances the 4 chips; sm:flex is one row.
  const layout = grid ? "grid grid-cols-2" : "grid grid-cols-2 sm:flex sm:flex-wrap";
  return (
    <div className={`${layout} gap-2 ${className}`}>
      {POPULAR_CITIES.map(({ key, canonical }) => (
        <Pressable
          key={key}
          type="button"
          onClick={() => onPick(canonical)}
          className="px-4 py-3 rounded-lg bg-background-alt border border-accent/40 text-gold-deep hover:bg-primary hover:border-primary hover:text-white transition-colors min-h-touch text-sm font-medium"
        >
          {/* MEH-1430: label wrapped so a future «· N» count can append inside. */}
          <span className="inline-flex items-center gap-1">
            <span>{t(`popular_cities.${key}`)}</span>
          </span>
        </Pressable>
      ))}
    </div>
  );
}
