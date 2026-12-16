// @ts-check
"use client";

import { LocateMeIcon } from "@/lib/location-icons";
import { useTranslations } from "next-intl";
import { POPULAR_LOCATION_CITIES } from "@/data/cities";
import Button from "@/components/ui/Button";
import ButtonSpinner from "@/components/ButtonSpinner";
import Pressable from "@/components/ui/Pressable";

/** Suggest a few cities from this feed, not an unrelated fixed list. */
export function scopedCityShortcuts(candidates, savedCity) {
  const candidatesWithSaved = [savedCity, ...candidates];
  const distinct = [...new Set(candidatesWithSaved
    .map((city) => typeof city === "string" ? city.trim() : "").filter(Boolean))];
  return distinct.slice(0, 3).map((canonical) => ({ key: null, canonical }));
}

export function LocationCityShortcuts({ onPick, savedCity = null, includeSaved = false, desktopWrap = false, className = "", testId = undefined, cities = undefined }) {
  const t = useTranslations("modals.location");
  const quickCities = cities ?? (includeSaved && savedCity && !POPULAR_LOCATION_CITIES.some(({ canonical }) => canonical === savedCity)
    ? [{ key: null, canonical: savedCity }, ...POPULAR_LOCATION_CITIES.slice(0, 3)]
    : POPULAR_LOCATION_CITIES);
  if (!quickCities.length) return null;
  return (
    <div className={`${cities ? "flex flex-wrap" : "grid grid-cols-2"} gap-2 ${desktopWrap ? "sm:flex sm:flex-wrap" : ""} ${className}`} data-testid={testId}>
      {quickCities.map(({ key, canonical }) => (
        <Pressable key={canonical} type="button" onClick={() => onPick(canonical)}
          // 15/12: the same look as every other choice in the sheets (the
          // events «מחר / סוף השבוע» chips, PillChoice off): a gold city chip
          // read as a different kind of control from the chips beside it.
          className="min-h-touch min-w-0 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-medium text-text hover:border-primary/40 focus-ring [overflow-wrap:anywhere]">
          {key ? t(`popular_cities.${key}`) : canonical}
        </Pressable>
      ))}
    </div>
  );
}

export function LocationNearMe({ onClick, pending = false, label, pendingLabel, testId = undefined, className = "" }) {
  return (
    <div className={`border-t border-border pt-3 ${className}`}>
      <Button type="button" onClick={onClick} disabled={pending} variant="outlined"
        className="w-full" data-testid={testId}>
        {pending ? <ButtonSpinner size={18} /> : <LocateMeIcon size={18} weight="bold" aria-hidden="true" />}
        {pending ? pendingLabel : label}
      </Button>
    </div>
  );
}
