// @ts-check
"use client";

/**
 * Purpose: City and «near me» inside a filter sheet. «When» is the panel's own «מתי?» (OrderDateRow.jsx).
 */
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Pressable from "@/components/ui/Pressable";
import CitySearch from "@/components/CitySearch";
import FilterSheetSection from "@/components/FilterSheetSection";
import InlineMessage from "@/components/ui/InlineMessage";
import { LocationCityShortcuts, LocationNearMe } from "@/components/LocationQuickActions";

export default function DiscoveryLocationFilters({ city, onSelectCity = undefined, onNearMe = undefined, onNearMeSuccess = undefined, savedCity = null, onClearCity = undefined, showHeading = false, cityInputId = "home-filter-city", fieldTestId = "home-sheet-day", onRequestNearMe = undefined }) {
  const t = useTranslations();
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
  const [query, setQuery] = useState(/** @type {string | null} */ (null));
  const rootRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const selectCity = (selected) => {
    const chosen = selected?.trim();
    if (!chosen) return;
    geoRequest.current?.abort();
    geoRequest.current = null;
    setGeoPending(false);
    setGeoError("");
    setQuery(null);
    onSelectCity?.(chosen);
  };
  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions -- only routes Escape from the city input inside (its focus target); a native listener here would stop React's own handlers
    <div ref={rootRef}
      data-testid={fieldTestId}
      onKeyDown={(event) => {
        // Autocomplete owns the first Escape; the containing sheet owns the next.
        if (event.key === "Escape" && event.target instanceof HTMLInputElement
          && event.target.getAttribute("aria-expanded") === "true") event.stopPropagation();
      }}>
      <FilterSheetSection title={showHeading ? t("home.location.delivery_panel_title") : null}>
        {geoError && <InlineMessage ref={geoNoticeRef} tabIndex={-1}>{geoError}</InlineMessage>}
        <CitySearch id={cityInputId} label={t("home.location.city")} openOnFocus={false}
          onClear={() => { setQuery(null); setGeoError(""); onClearCity?.(); }}
          value={query ?? city ?? ""} onChange={(value) => { setQuery(value); setGeoError(""); }} onSubmit={selectCity} />
        {(!city || query === "") && !query?.trim() && (
          <LocationCityShortcuts onPick={selectCity} savedCity={savedCity} includeSaved testId="home-city-shortcuts" />
        )}
        {onClearCity && (
          <Pressable type="button" onClick={() => { setQuery(null); setGeoError(""); onClearCity(); }}
            className="min-h-touch text-sm text-primary focus-ring" data-testid="home-filter-clear-current-city">
            {modal("clear_location")}
          </Pressable>
        )}
        {(onNearMe || onRequestNearMe) && (
          <LocationNearMe onClick={onRequestNearMe ?? chooseNearMe} pending={geoPending} pendingLabel={modal("geo_loading")}
            label={t("home.location.near_me")} testId="home-delivery-near-me" />
        )}
      </FilterSheetSection>
    </div>
  );
}
