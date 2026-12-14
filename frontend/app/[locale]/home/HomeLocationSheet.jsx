// @ts-check
/**
 * Module:   HomeLocationSheet
 * Purpose:  What «איפה אתם?» opens on the home page (Sapir 14/12: «לא כזה
 *           יפה שהאפשרויות מוצגות למטה»): one screen that answers the question
 *           in one step, as Airbnb's «Where» does. Full screen on a phone with
 *           the question at the top, a panel under the top edge from md (the
 *           header search sheet's shell). In it: «קרוב אליי» first, the city
 *           saved on this device, a city field with suggestions, and the four
 *           big cities. Every string already exists (home.location,
 *           modals.location).
 * Touches:  nothing itself: the page's handlers (use-home-page handleNearMe,
 *           handleCitySelected) run the choice.
 * Does NOT: clear a location (the ActiveFilterChip under the filter row does),
 *           geocode «קרוב אליי» to a city (that is LocationModal's, for the
 *           delivery-day path), or keep state beyond the typed text.
 * Related:  HomeLocationChip.jsx (opens it), components/HeaderSearchSheet.jsx
 *           (the same shell), components/LocationModal.jsx (POPULAR_CITIES).
 * History:  Sapir 14/12 replaced the two-button bottom sheet (13/12), whose
 *           «משלוח לעיר שלי» opened a second modal to ask the city.
 */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Crosshair, MapPin, Truck, X } from "@phosphor-icons/react";
import FullScreenSheet from "@/components/ui/FullScreenSheet";
import Heading from "@/components/ui/Heading";
import CitySearch from "@/components/CitySearch";
import { POPULAR_CITIES } from "@/components/LocationModal";
import ButtonSpinner from "@/components/ButtonSpinner";
import IconButton from "@/components/ui/IconButton";
import InlineMessage from "@/components/ui/InlineMessage";
import MapContourMark from "@/components/ui/MapContourMark";
import Pressable from "@/components/ui/Pressable";

const ROW = "w-full flex items-center gap-3 min-h-14 px-4 rounded-lg border text-start text-base font-medium transition focus-ring";
const ROW_IDLE = "bg-surface border-border text-text hover:border-primary";
const ROW_ON = "bg-green-50 border-primary text-primary";
const CITY_CHIP = "w-full sm:w-auto inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-border bg-surface text-sm font-medium text-text hover:border-primary hover:text-primary transition focus-ring";

/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: (opts?: { inPlace?: boolean }) => Promise<"ok" | "denied" | "failed"> | void,
 *   onSelectCity: (city: string) => void,
 * }} props
 */
export default function HomeLocationSheet({ open, onClose, ...p }) {
  return (
    <FullScreenSheet
      open={open}
      onClose={onClose}
      labelledBy="home-location-title"
      testId="home-location-panel"
      className="relative pb-8 md:max-h-[80vh] md:max-w-md md:p-5"
    >
      {/* The body mounts with the panel, so a closed sheet forgets what was
          typed and any old error, and a late answer from the browser after
          she closed it lands nowhere. */}
      <LocationSheetBody onClose={onClose} {...p} />
    </FullScreenSheet>
  );
}

/** @param {Omit<Parameters<typeof HomeLocationSheet>[0], "open">} props */
function LocationSheetBody({ onClose, ...p }) {
  const t = useTranslations();
  const [typed, setTyped] = useState("");
  // Sapir 14/12 (what LocationModal did): the screen stays open while the
  // browser looks, and a denial is said here, with the city field focused.
  const [geoError, setGeoError] = useState("");
  /** @param {string} city */
  const pick = (city) => {
    const c = city.trim();
    if (!c) return;
    p.onSelectCity(c);
    onClose();
  };
  const saved = p.cityActive || p.userCity;
  const nearMe = async () => {
    setGeoError("");
    const result = await p.onNearMe({ inPlace: true });
    if (!result || result === "ok") {
      onClose();
      return;
    }
    setGeoError(t(result === "denied" ? "modals.location.geo_denied" : "modals.location.geo_failure"));
    document.getElementById("home-location-city-search")?.focus();
  };
  return (
    <>
        <MapContourMark />
        <div className="relative flex items-center justify-between gap-2">
          <Heading level={2} size={3} id="home-location-title">
            {t("home.location.label")}
          </Heading>
          <IconButton
            onClick={onClose}
            label={t("common.aria.close")}
            className="shrink-0 flex items-center justify-center w-11 h-11 rounded-full focus-ring text-fg-muted hover:bg-primary/5"
            data-testid="home-location-close"
          >
            <X size={24} weight="regular" aria-hidden="true" />
          </IconButton>
        </div>
        <p className="relative text-sm text-fg-muted mt-1 mb-5 pe-10">{t("modals.location.subtitle")}</p>
        <div className="relative flex flex-col gap-2">
          <Pressable
            onClick={nearMe}
            disabled={p.geoLoading}
            aria-pressed={Boolean(p.geoActive)}
            data-testid="home-location-near-me"
            className={`${ROW} ${p.geoActive ? ROW_ON : ROW_IDLE}`}
          >
            {p.geoLoading ? <ButtonSpinner size={20} /> : <Crosshair size={20} weight="bold" aria-hidden="true" className="shrink-0 text-primary" />}
            {p.geoLoading ? t("home.location.searching") : t("home.location.near_me")}
          </Pressable>
          {saved && (
            <Pressable
              onClick={() => pick(String(saved))}
              aria-pressed={Boolean(p.cityActive)}
              data-testid="home-location-city"
              className={`${ROW} ${p.cityActive ? ROW_ON : ROW_IDLE}`}
            >
              <Truck size={20} weight="bold" aria-hidden="true" className="shrink-0 text-primary" />
              <span className="min-w-0 truncate">{t("home.location.city_set", { city: String(saved) })}</span>
            </Pressable>
          )}
        </div>
        {geoError && <InlineMessage className="relative mt-3">{geoError}</InlineMessage>}
        <div className="relative mt-5">
          <CitySearch
            id="home-location-city-search"
            label={t("modals.location.search_label")}
            value={typed}
            onChange={(v) => {
              setTyped(v);
              if (geoError) setGeoError("");
            }}
            onSubmit={(v) => pick(typeof v === "string" ? v : typed)}
            placeholder={t("modals.location.search_placeholder")}
          />
        </div>
        <ul className="relative mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" aria-label={t("modals.location.aria_label")}>
          {POPULAR_CITIES.map(({ key, canonical }) => (
            <li key={key}>
              <Pressable onClick={() => pick(canonical)} className={CITY_CHIP} data-testid={`home-location-popular-${key}`}>
                <MapPin size={14} weight="bold" aria-hidden="true" className="me-1" />
                {t(`modals.location.popular_cities.${key}`)}
              </Pressable>
            </li>
          ))}
        </ul>
    </>
  );
}
