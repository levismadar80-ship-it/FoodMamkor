// @ts-check
"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Crosshair } from "@phosphor-icons/react";
import Pressable from "@/components/ui/Pressable";
import { POPULAR_LOCATION_CITIES } from "@/data/cities";
import CitySearch from "@/components/CitySearch";
import InlineMessage from "@/components/ui/InlineMessage";
import ButtonSpinner from "@/components/ButtonSpinner";
import { DeliveryDayRow } from "@/components/DeliveryDayRow";

export default function HomeDayFilter({ city, days, onSelectDay, onClearDays, onSelectCity, autoOpen = false, combined = false, onNearMe = undefined, onNearMeSuccess = undefined, savedCity = null, onClearCity = undefined }) {
  const t = useTranslations("home.producers");
  const location = useTranslations("home.location");
  const modal = useTranslations("modals.location");
  const geoRequest = useRef(/** @type {AbortController | null} */ (null));
  const [geoPending, setGeoPending] = useState(false);
  const [geoError, setGeoError] = useState("");
  const geoNoticeRef = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  useEffect(() => () => geoRequest.current?.abort(), []);
  useEffect(() => {
    // Read the fallback without reopening autocomplete or the iOS keyboard.
    if (geoError && document.activeElement !== rootRef.current?.querySelector("input")) {
      geoNoticeRef.current?.focus();
    }
  }, [geoError]);
  const chooseNearMe = async () => {
    if (geoRequest.current || !onNearMe) return;
    const request = new AbortController();
    geoRequest.current = request;
    setGeoError("");
    setGeoPending(true);
    let result;
    try {
      result = await onNearMe({ signal: request.signal });
    } catch {
      result = "failed";
    }
    if (request.signal.aborted) return;
    geoRequest.current = null;
    setGeoPending(false);
    if (result === "ok") {
      onNearMeSuccess?.();
    } else {
      setGeoError(result === "denied" ? modal("geo_denied") : modal("geo_failure"));
    }
  };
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
    geoRequest.current?.abort();
    geoRequest.current = null;
    setGeoPending(false);
    setGeoError("");
    focusDayAfterCity.current = autoOpen || combined;
    if (!autoOpen && !combined) rootRef.current?.querySelector("button")?.focus();
    setNeedCity(false);
    setQuery(null);
    onSelectCity?.(chosen);
  };
  const quickCities = savedCity && !POPULAR_LOCATION_CITIES.some(({ canonical }) => canonical === savedCity)
    ? [{ key: null, canonical: savedCity }, ...POPULAR_LOCATION_CITIES.slice(0, 3)]
    : POPULAR_LOCATION_CITIES;
  return (
    <div ref={rootRef} data-testid="home-sheet-day">
      {combined && (
        <div className="space-y-2 py-2">
          {geoError && <InlineMessage ref={geoNoticeRef} tabIndex={-1}>{geoError}</InlineMessage>}
          <CitySearch id="home-filter-city" label={location("city")} openOnFocus={false}
            value={query ?? city ?? ""} onChange={(value) => { setQuery(value); setGeoError(""); }} onSubmit={selectCity} />
          {!city && <p className="text-sm text-muted" data-testid="home-delivery-day-city-hint">{t("day_choose_city")}</p>}
          {(!city || query === "") && !query?.trim() && (
            <div className="grid grid-cols-2 gap-2" data-testid="home-city-shortcuts">
              {quickCities.map(({ key, canonical }) => (
                <Pressable key={canonical} onClick={() => selectCity(canonical)}
                  className="min-h-touch min-w-0 truncate rounded-md border border-border bg-surface px-2 text-sm text-text hover:border-primary focus-ring">
                  {key ? modal(`popular_cities.${key}`) : canonical}
                </Pressable>
              ))}
            </div>
          )}
          {onClearCity && (
            <Pressable type="button" onClick={() => { setQuery(null); setGeoError(""); onClearCity(); }}
              className="min-h-touch text-sm text-primary focus-ring" data-testid="home-filter-clear-current-city">
              {modal("clear_location")}
            </Pressable>
          )}
          {onNearMe && (
            <Pressable type="button" onClick={chooseNearMe} disabled={geoPending}
              className="flex min-h-touch items-center gap-2 text-sm text-primary focus-ring"
              data-testid="home-delivery-near-me">
              {geoPending ? <ButtonSpinner size={16} /> : <Crosshair size={16} aria-hidden="true" />}
              {geoPending ? modal("geo_loading") : location("near_me")}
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
