// @ts-check
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import CitySearch from "@/components/CitySearch";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";

export default function HomeDayFilter({ city, days, onSelectDay, onClearDays, onSelectCity }) {
  const t = useTranslations("home.producers");
  const [needCity, setNeedCity] = useState(false);
  const [query, setQuery] = useState("");
  return (
    <div className="mt-3" data-testid="home-sheet-day">
      <DeliveryDayRow cityActive={city} daysActive={days} onClearDays={onClearDays}
        onSelectDay={city ? onSelectDay : () => setNeedCity(true)} inRow largeTapTarget />
      {!city && needCity && (
        <CitySearch id="home-filter-city" label={t("day_choose_city")} value={query}
          onChange={setQuery} onSubmit={(selected) => {
            const chosen = selected?.trim();
            if (chosen) { setNeedCity(false); setQuery(""); onSelectCity?.(chosen); }
          }}
          className="mt-3" />
      )}
    </div>
  );
}
