// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import CitySearch from "@/components/CitySearch";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";

export default function HomeDayFilter({ city, days, onSelectDay, onClearDays, onSelectCity, autoOpen = false }) {
  const t = useTranslations("home.producers");
  const [needCity, setNeedCity] = useState(false);
  const [query, setQuery] = useState("");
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
  return (
    <div ref={rootRef} data-testid="home-sheet-day">
      <DeliveryDayRow cityActive={city} daysActive={days} onClearDays={onClearDays}
        onSelectDay={city ? onSelectDay : () => setNeedCity(true)} inRow sheetRow autoOpen={autoOpen} />
      {!city && needCity && (
        <CitySearch id="home-filter-city" label={t("day_choose_city")} value={query}
          onChange={setQuery} onSubmit={(selected) => {
            const chosen = selected?.trim();
            if (chosen) {
              focusDayAfterCity.current = autoOpen;
              if (!autoOpen) rootRef.current?.querySelector("button")?.focus();
              setNeedCity(false);
              setQuery("");
              onSelectCity?.(chosen);
            }
          }}
          className="mb-3" />
      )}
    </div>
  );
}
