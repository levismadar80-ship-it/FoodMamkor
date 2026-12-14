// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Crosshair } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import CitySearch from "@/components/CitySearch";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";

export default function HomeDayFilter({ city, days, onSelectDay, onClearDays, onSelectCity, autoOpen = false, combined = false, onNearMe = undefined }) {
  const t = useTranslations("home.producers");
  const location = useTranslations("home.location");
  const [needCity, setNeedCity] = useState(false);
  const [query, setQuery] = useState(/** @type {string | null} */ (null));
  const rootRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const focusDayAfterCity = useRef(false);
  useEffect(() => {
    if (city && focusDayAfterCity.current) {
      focusDayAfterCity.current = false;
      const firstDay = rootRef.current?.querySelector('[data-testid^="delivery-day-pill-"]');
      if (firstDay instanceof HTMLElement) firstDay.focus();
    }
    if (!city && needCity) rootRef.current?.querySelector("input")?.focus();
  }, [city, needCity]);
  const selectCity = (selected) => {
    const chosen = selected?.trim();
    if (!chosen) return;
    focusDayAfterCity.current = autoOpen || combined;
    if (!autoOpen && !combined) rootRef.current?.querySelector("button")?.focus();
    setNeedCity(false);
    setQuery(null);
    onSelectCity?.(chosen);
  };
  return (
    <div ref={rootRef} data-testid="home-sheet-day">
      {combined && (
        <div className="space-y-2 py-2">
          <CitySearch id="home-filter-city" label={location("city")}
            value={query ?? city ?? ""} onChange={setQuery} onSubmit={selectCity} />
          {onNearMe && (
            <Pressable type="button" onClick={onNearMe}
              className="flex min-h-touch items-center gap-2 text-sm text-primary focus-ring"
              data-testid="home-delivery-near-me">
              <Crosshair size={16} aria-hidden="true" />{location("near_me")}
            </Pressable>
          )}
        </div>
      )}
      {(!combined || city) && (
        <DeliveryDayRow cityActive={city} daysActive={days} onClearDays={onClearDays}
          onSelectDay={city ? onSelectDay : () => setNeedCity(true)} inRow sheetRow autoOpen={autoOpen || combined} />
      )}
      {!combined && !city && needCity && (
        <CitySearch id="home-filter-city" label={t("day_choose_city")} value={query ?? ""}
          onChange={setQuery} onSubmit={selectCity} className="mb-3" />
      )}
    </div>
  );
}
