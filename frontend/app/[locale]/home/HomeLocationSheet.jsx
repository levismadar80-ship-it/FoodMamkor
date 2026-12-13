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

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Crosshair, MapPin, Truck, X } from "@phosphor-icons/react";
import useDialogFocus, { useDialogEscape } from "@/hooks/useDialogFocus";
import CitySearch from "@/components/CitySearch";
import { POPULAR_CITIES } from "@/components/LocationModal";
import ButtonSpinner from "@/components/ButtonSpinner";
import IconButton from "@/components/ui/IconButton";
import Pressable from "@/components/ui/Pressable";

const ROW = "w-full flex items-center gap-3 min-h-14 px-4 rounded-xl border text-start text-base font-medium transition focus-ring";
const ROW_IDLE = "bg-surface border-border text-text hover:border-primary";
const ROW_ON = "bg-green-50 border-primary text-primary";
const CITY_CHIP = "w-full sm:w-auto inline-flex items-center justify-center min-h-11 px-4 rounded-full border border-border bg-surface text-sm font-medium text-text hover:border-primary hover:text-primary transition focus-ring";

/** The page behind a modal does not scroll (same as ui/Dialog.jsx). @param {boolean} open */
function useLockScroll(open) {
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
}

/**
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: () => void,
 *   onSelectCity: (city: string) => void,
 * }} props
 */
export default function HomeLocationSheet({ open, onClose, ...p }) {
  const t = useTranslations();
  const ref = useRef(null);
  const [typed, setTyped] = useState("");
  useDialogFocus(ref, open);
  useDialogEscape(open, onClose);
  useLockScroll(open);
  if (!open) return null;
  /** @param {string} city */
  const pick = (city) => {
    const c = city.trim();
    if (!c) return;
    p.onSelectCity(c);
    onClose();
  };
  const saved = p.cityActive || p.userCity;
  return createPortal(
    <div
      role="presentation"
      className="fixed inset-0 z-modal md:bg-black/40"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby="home-location-title"
        data-testid="home-location-panel"
        className="h-dvh overflow-y-auto overscroll-contain w-full bg-background px-4 pb-8 pt-[max(1rem,env(safe-area-inset-top))] md:h-auto md:max-h-[80vh] md:max-w-md md:mx-auto md:mt-20 md:rounded-xl md:bg-surface md:p-5 md:shadow-xl"
      >
        <div className="flex items-center justify-between gap-2 mb-4">
          <h2 id="home-location-title" className="font-headline-md text-xl font-bold text-text">
            {t("home.location.label")}
          </h2>
          <IconButton
            onClick={onClose}
            label={t("common.aria.close")}
            className="shrink-0 flex items-center justify-center w-11 h-11 rounded-full focus-ring text-fg-muted hover:bg-primary/5"
            data-testid="home-location-close"
          >
            <X size={24} weight="regular" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="flex flex-col gap-2">
          <Pressable
            onClick={() => {
              p.onNearMe();
              onClose();
            }}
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
        <div className="mt-5">
          <CitySearch
            id="home-location-city-search"
            label={t("modals.location.search_label")}
            value={typed}
            onChange={(v) => setTyped(v)}
            onSubmit={(v) => pick(typeof v === "string" ? v : typed)}
            placeholder={t("modals.location.search_placeholder")}
          />
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" aria-label={t("modals.location.aria_label")}>
          {POPULAR_CITIES.map(({ key, canonical }) => (
            <li key={key}>
              <Pressable onClick={() => pick(canonical)} className={CITY_CHIP} data-testid={`home-location-popular-${key}`}>
                <MapPin size={14} weight="bold" aria-hidden="true" className="me-1" />
                {t(`modals.location.popular_cities.${key}`)}
              </Pressable>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
