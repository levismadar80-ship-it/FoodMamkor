// @ts-check
"use client";

import { narrowerThan } from "@/lib/screen-widths";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import CitySearch from "@/components/CitySearch";
import { canLocate, locateCity } from "@/lib/locate-city";
import { useMediaQuery } from "@/lib/use-client-store";
import { readUserCity, useUserCity } from "@/lib/use-user-city";
import Button from "@/components/ui/Button";
import Dialog from "@/components/ui/Dialog";
import InlineMessage from "@/components/ui/InlineMessage";
import { LocationNearMe } from "@/components/LocationQuickActions";
import PopularCityChips from "@/components/PopularCityChips";
import Pressable from "@/components/ui/Pressable";
import { sameTown } from "@/lib/city-key";
import { useCityLabel } from "@/lib/place-names-context";
import WindowHead from "@/components/ui/WindowHead";

export default function LocationModal({ open, onClose, onSelectCity, onNearMe = undefined, savedCity, onClearLocation, fulfillmentControl = undefined, fulfillmentFrom = 0, currentCity = "", denied = false }) {
  const t = useTranslations("modals.location");
  const cityLabel = useCityLabel();
  const [searchValue, setSearchValue] = useState(/** @type {string | null} */ (null));
  const [geoLoading, setGeoLoading] = useState(false);
  // MEH-1192: inline (non-native) geolocation failure message. Replaces the
  // old native alert() so a failed/denied locate keeps the user IN the modal
  // with a path forward (pick a city) instead of a browser dead-end dialog.
  const [geoError, setGeoError] = useState("");
  const { setCity: saveCity } = useUserCity();
  // MEH-3080 (Sapir 22/12): below this width the page's own row shows «משלוח»
  // and «איסוף עצמי» right behind the dialog, so asking again here is a
  // duplicate. From it up the dialog is the only place that asks.
  const rowAsks = useMediaQuery(narrowerThan(fulfillmentFrom)) === true;
  const howControl = rowAsks ? null : fulfillmentControl;
  // Whether the text typed since the window opened is a known city.
  const typedKnown = useRef(false);
  const homeGeoRequest = useRef(/** @type {AbortController | null} */ (null));

  // Modal stays mounted (renders null) when closed, so state survives a
  // close/reopen — clear any stale inline geo error on close (MEH-1192).
  // During render, not in the effect below (react-hooks/set-state-in-effect).
  if (!open && searchValue !== null) setSearchValue(null);
  if (!open && geoError) setGeoError("");
  if (!open && geoLoading) setGeoLoading(false);
  useEffect(() => {
    if (!open) return;
    return () => {
      homeGeoRequest.current?.abort();
      homeGeoRequest.current = null;
    };
  }, [open]);

  // A window opened again has not been typed in yet.
  useEffect(() => {
    if (!open) typedKnown.current = false;
  }, [open]);

  if (!open) return null;

  const handleCityPick = (city, known = true) => {
    homeGeoRequest.current?.abort();
    onSelectCity(city);
    // MEH-3080: the first city a visitor names is remembered here, so events,
    // group buys and rescue do not ask it again. Filtering one of them by
    // another city later does not move the saved one (MEH-3857); home, the map
    // and the list save every pick themselves in onSelectCity. Typed text that
    // is no city filters the page and is not remembered.
    if (known && !readUserCity()) saveCity(city);
    onClose();
  };

  // MEH-1192: commit ONLY on submit. CitySearch's onChange fires per keystroke
  // (correct — it drives the dropdown); onSubmit fires on Enter / dropdown pick
  // and carries the chosen value as its argument. Same contract MapClient uses
  // (MapClient.jsx:545). Read the argument, not searchValue — when a suggestion
  // is picked CitySearch calls onChange(city) then onSubmit(city) in the same
  // tick, so the searchValue state is not yet updated.
  const handleSearchSubmit = (submitted) => {
    const city = (typeof submitted === "string" ? submitted : searchValue ?? currentCity).trim();
    if (city) handleCityPick(city, typedKnown.current);
  };

  // MEH-1192: inline failure instead of a native alert / silent "מיקום נוכחי"
  // filter. Keep the modal open, surface the message, and focus the city field.
  const showGeoError = (message) => {
    setGeoLoading(false);
    setGeoError(message);
    document.getElementById("location-modal-city")?.focus();
  };

  // MEH-4017: the location → city flow lives in lib/locate-city.js, shared
  // with the delivery checker. It keeps the GPS fix before the reverse
  // geocode (MEH-1192 R1) and sends Nominatim the rounded point (MEH-3219).
  const handleGeo = async () => {
    if (homeGeoRequest.current) return;
    if (onNearMe) {
      const request = new AbortController();
      homeGeoRequest.current = request;
      setGeoError("");
      setGeoLoading(true);
      let result;
      try {
        result = await onNearMe({ signal: request.signal });
      } catch {
        result = "failed";
      }
      if (request.signal.aborted) return;
      homeGeoRequest.current = null;
      setGeoLoading(false);
      if (result === "ok") onClose();
      else showGeoError(result === "denied" ? t("geo_denied") : t("geo_failure"));
      return;
    }
    if (!canLocate()) {
      showGeoError(t("geo_failure"));
      return;
    }
    setGeoError("");
    setGeoLoading(true);
    const found = await locateCity();
    if ("city" in found) {
      setGeoLoading(false);
      handleCityPick(found.city);
    } else {
      // PERMISSION_DENIED → distinct message; anything else → generic.
      showGeoError(found.error === "denied" ? t("geo_denied") : t("geo_failure"));
    }
  };

  return (
    <Dialog
      mobileSheet
      onClose={onClose}
      labelledBy="location-modal-title"
      describedBy="location-modal-subtitle"
      className="relative"
    >
        {/* MEH-1430: map-contour texture — decorative, primary @6%, top-END
            corner only (end-0 mirrors with the reading direction). The
            combined picker leaves the background clear behind its options. */}
        {!howControl && <svg
          aria-hidden="true"
          focusable="false"
          viewBox="0 0 160 160"
          className="pointer-events-none absolute top-0 end-0 w-40 h-40 text-primary opacity-[0.06]"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M160 18c-22 4-38 14-46 30s-4 34-20 44-38 6-52 18-18 32-14 50" />
          <path d="M160 40c-16 3-28 11-33 23s-2 27-15 36-30 6-42 15-14 24-11 46" />
          <path d="M160 62c-11 2-19 8-22 17s0 19-9 26-22 5-31 12-10 18-8 43" />
          <path d="M160 86c-7 1-12 5-13 11s1 12-5 17-14 4-20 9-6 12-5 37" />
          <circle cx="132" cy="112" r="6" />
        </svg>}

        {/* The first focus is the X, not the city field, which would raise the
            phone's keyboard the moment the window opens (MEH-2039). */}
        {/* The X is on a phone too (MEH-3271): a way out that needs no drag. */}
        <WindowHead id="location-modal-title" title={t("title")} size={2} onClose={onClose} closeLabel={t("close_aria")}
          autofocusClose explainId="location-modal-subtitle" className="relative mb-5">
          {t("subtitle")}
        </WindowHead>

        {howControl && <div className="relative mb-3 border-b border-border pb-3">{howControl}</div>}
        {/* Sapir 28/12: the city of the last visit is the first button. Not when
            it is the city already chosen: the field below shows that one. */}
        {savedCity && !sameTown(savedCity, currentCity) && (
          <Button type="button" className="w-full mb-3" onClick={() => handleCityPick(savedCity)}>
            {t("use_saved_city", { city: cityLabel(savedCity) })}
          </Button>
        )}
        <CitySearch
          id="location-modal-city"
          label={t("search_label")}
          value={searchValue ?? currentCity}
          inlineSuggestions={Boolean(howControl)}
          onChange={(v, meta) => {
            typedKnown.current = meta?.known ?? true;
            setSearchValue(v);
            if (geoError) setGeoError("");
          }}
          onKnownChange={(known) => { typedKnown.current = known; }}
          onSubmit={handleSearchSubmit}
          placeholder={t("search_placeholder")}
          className="mb-4"
        />

        {/* Sapir 29/12: the big cities are for a visitor whose city is not known yet. */}
        {!savedCity && !currentCity && <PopularCityChips onPick={handleCityPick} />}

        <LocationNearMe onClick={handleGeo} pending={geoLoading} pendingLabel={t("geo_loading")}
          label={t("geo_button")} className="mb-3" testId="location-modal-near-me" />
        {/* Beside the button it answers, not up under the city field (24/12). */}
        {(geoError || denied) && (
          <InlineMessage className="-mt-1 mb-3 text-center">
            {geoError || t("geo_denied")}
          </InlineMessage>
        )}

        {/* Only an action that does something: the X already closes (Sapir 29/12). */}
        {onClearLocation && (
          <Pressable
            type="button"
            onClick={() => { onClearLocation(); onClose(); }}
            className="w-full flex items-center justify-center text-sm text-fg-muted hover:text-primary transition-colors min-h-touch px-4 py-3"
          >
            {t("clear_location")}
          </Pressable>
        )}
    </Dialog>
  );
}
