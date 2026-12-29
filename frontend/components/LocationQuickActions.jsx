// @ts-check
"use client";

/**
 * Purpose: City shortcuts and the «near me» button used by the location pickers.
 */
import { LocateMeIcon } from "@/lib/location-icons";
import Button from "@/components/ui/Button";
import Divided from "@/components/ui/Divided";
import ButtonSpinner from "@/components/ButtonSpinner";
import PopularCityChips, { POPULAR_CITIES } from "@/components/PopularCityChips";

/** Suggest a few cities from this feed, not an unrelated fixed list. */
export function scopedCityShortcuts(candidates, savedCity) {
  const candidatesWithSaved = [savedCity, ...candidates];
  const distinct = [...new Set(candidatesWithSaved
    .map((city) => typeof city === "string" ? city.trim() : "").filter(Boolean))];
  return distinct.slice(0, 3).map((canonical) => ({ key: null, canonical }));
}

/** The popular-city chips, with the saved city first when asked. Drawn by PopularCityChips (one owner, MEH-4467). */
export function LocationCityShortcuts({ onPick, savedCity = null, includeSaved = false, desktopWrap = false, className = "", testId = undefined, cities = undefined }) {
  const quickCities = cities ?? (includeSaved && savedCity && !POPULAR_CITIES.some(({ canonical }) => canonical === savedCity)
    ? [{ key: null, canonical: savedCity }, ...POPULAR_CITIES.slice(0, 3)]
    : POPULAR_CITIES);
  return (
    <PopularCityChips onPick={onPick} cities={quickCities} grid={!desktopWrap} wrap={Boolean(cities)}
      className={className} testId={testId} />
  );
}

export function LocationNearMe({ onClick, pending = false, label, pendingLabel, testId = undefined, className = "" }) {
  return (
    <Divided className={className}>
      <Button type="button" onClick={onClick} disabled={pending} variant="outlined"
        className="w-full" data-testid={testId}>
        {pending ? <ButtonSpinner size={18} /> : <LocateMeIcon size={18} weight="bold" aria-hidden="true" />}
        {pending ? pendingLabel : label}
      </Button>
    </Divided>
  );
}
