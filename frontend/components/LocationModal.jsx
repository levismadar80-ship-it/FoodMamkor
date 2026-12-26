// @ts-check
"use client";

import { acquireScrollLock } from "@/lib/scroll-lock";
import { tabStops } from "@/lib/tab-stops";
import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import CitySearch from "@/components/CitySearch";
import { useFocusReturn } from "@/lib/use-focus-return";
import { canLocate, locateCity } from "@/lib/locate-city";
import { useMediaQuery } from "@/lib/use-client-store";
import { readUserCity, useUserCity } from "@/lib/use-user-city";
import Button from "@/components/ui/Button";
import InlineMessage from "@/components/ui/InlineMessage";
import { LocationNearMe } from "@/components/LocationQuickActions";
import PopularCityChips from "@/components/PopularCityChips";
import Pressable from "@/components/ui/Pressable";
import { useCityLabel } from "@/lib/place-names-context";
import useBackCloses from "@/lib/use-back-closes";
import useDragToClose from "@/lib/use-drag-to-close";

export default function LocationModal({ open, onClose, onSelectCity, onNearMe = undefined, savedCity, onClearLocation, fulfillmentControl = undefined, fulfillmentFrom = 0, currentCity = "", denied = false }) {
  const t = useTranslations("modals.location");
  const cityLabel = useCityLabel();
  useBackCloses(open, onClose); // the phone's Back closes it (Sapir 22/12)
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
  const rowAsks = useMediaQuery(`(max-width: ${fulfillmentFrom - 1}px)`) === true;
  const howControl = rowAsks ? null : fulfillmentControl;
  // Whether the text typed since the window opened is a known city.
  const typedKnown = useRef(false);
  const homeGeoRequest = useRef(/** @type {AbortController | null} */ (null));
  const overlayRef = useRef(null);
  // MEH-2039: the trap needs the PANEL, not the overlay — the overlay is
  // fixed inset-0 and contains the backdrop, so scoping the focusables query
  // to it would be scoping to "the whole screen".
  const panelRef = useRef(null);
  const dragHandle = useDragToClose({ panelRef, onClose });
  const closeRef = useRef(null);

  // Already present before MEH-2039 — NOT duplicated. The ticket's audit table
  // marked focus-return absent for this file; the code disagreed and the code wins.
  useFocusReturn(open);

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

  // The effect below runs on open only. A caller that passes an inline onClose
  // (the list, the map) re-renders on every tile pick or finished fetch; with
  // onClose in the deps each of those moved focus back to the X.
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  // MEH-2039: Esc (pre-existing) + Tab trap + initial focus + body scroll lock.
  // REUSES: LoginPromptModal.jsx:42-77 — the same four concerns in one effect,
  // copied rather than reinvented.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === "Escape") { onCloseRef.current(); return; }
      if (e.key !== "Tab") return;

      // MEH-1430: the X is display:none on mobile (bottom-sheet, no X), so
      // the trap skips anything not rendered — otherwise a wrap would aim at
      // an element that cannot take focus and the Tab would leave the panel.
      const focusables = tabStops(panelRef.current);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      // MEH-3271: focus that has left the panel (a click on the scrim, a
      // removed element) is pulled back in, not allowed to walk the page.
      const outside = !panelRef.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    // On the window, not the document (useDialogEscape's rule): the App Router
    // hydrates React onto the document, so a field inside that stops its own
    // Escape (CitySearch closing its open list) shared the node with this
    // listener and the first Escape closed the whole sheet.
    window.addEventListener("keydown", onKey);

    // Initial focus goes to the CLOSE button, not the city field. Focusing a
    // text input here would raise the on-screen keyboard the instant the modal
    // opens on mobile — the primary surface. Matches CertModal
    // (KashrutBadgeStrip.jsx), which focuses its close control for the same
    // reason. The city field still receives focus on a geolocation failure,
    // where the user has been given an explicit reason to type.
    // MEH-1430: on mobile the X is hidden, so focus() on it is a no-op; fall
    // back to the panel itself (tabIndex -1) — still no keyboard raised.
    closeRef.current?.focus();
    if (document.activeElement !== closeRef.current) panelRef.current?.focus();

    const releaseScroll = acquireScrollLock(document.body);

    return () => {
      window.removeEventListener("keydown", onKey);
      releaseScroll();
      typedKnown.current = false;
    };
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
    <div
      ref={overlayRef}
      className="fixed inset-0 z-modal !m-0 flex items-end sm:items-center justify-center bg-black/40 enter-scrim sm:px-4"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
      role="presentation"
    >
      {/* MEH-2039: aria-label -> aria-labelledby. The panel HAS a visible <h2>,
          and APG/MDN both say the accessible name should come from it rather
          than from a parallel string a screen-reader user cannot see change. */}
      {/* MEH-1430 (C hybrid): mobile = bottom-sheet anchored to the bottom
          edge (rounded top, grab handle, no X); sm+ = the centered dialog.
          Cream surface (bg-background), primary-tinted backdrop above. The
          bottom padding clears the iOS home indicator on the sheet. */}
      <div
        ref={panelRef}
        tabIndex={-1}
        className="vv-pin enter-sheet sm:enter-dialog bg-background rounded-t-xl sm:rounded-lg shadow-xl w-full sm:max-w-md px-6 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:p-6 relative max-h-[calc(100dvh_-_12px)] overflow-y-auto overscroll-contain focus:outline-none"
        role="dialog"
        aria-modal="true"
        aria-labelledby="location-modal-title"
        aria-describedby="location-modal-subtitle"
      >
        {/* MEH-2038: end-4 (visual LEFT in RTL) — the X mirrors to the END of
            the reading direction. At start-4 it sat exactly where the Hebrew
            <h2>/<p> begin and covered them. bg-background replaces
            bg-background-secondary, which matched no token in
            tailwind.tokens.json and rendered transparent — see PR for the
            measured contrast ratios. */}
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

        {/* MEH-1430: grab handle, phone only. MEH-4467: it used to be a picture
            of a handle; now the sheet follows the finger and closes on a pull
            down. The negative margin with the same padding gives the finger the
            whole top strip without moving the line. */}
        <div
          className="relative flex justify-center -mx-6 -mt-3 pt-3 pb-3 cursor-grab touch-none sm:hidden"
          data-testid="location-modal-handle"
          {...dragHandle}
          aria-hidden="true"
        >
          <div className="w-11 h-[5px] rounded-full bg-border" />
        </div>

        {/* MEH-1430 had the X on desktop only; MEH-3271 (Sapir 18/11) shows it
            on the phone sheet too — a visible, non-drag way out (WCAG 2.2
            2.5.7), as iOS and Material sheets carry one.
            MEH-2306: z-10 because the h2/p below are `relative` (to paint over
            the contour SVG) and come later in the DOM, so without it the h2
            paints over the X and takes its clicks. */}
        <Pressable
          ref={closeRef}
          type="button"
          onClick={onClose}
          className="absolute z-10 top-4 end-4 w-11 h-11 rounded-full bg-background hover:bg-green-50 flex items-center justify-center text-text transition-colors"
          aria-label={t("close_aria")}
        >
          <X size={16} weight="regular" />
        </Pressable>

        {/* MEH-2038: pe-10 (40px) reserves the button's footprint — it spans
            16→60px from the card edge while the p-6 content box starts at 24px,
            so 36px of overlap needs clearing. */}
        <h2
          id="location-modal-title"
          className="relative font-headline-md text-headline-md font-bold text-text mb-1 pe-10"
        >
          {t("title")}
        </h2>
        <p id="location-modal-subtitle" className="relative text-fg-muted text-sm mb-5 pe-10">
          {t("subtitle")}
        </p>

        {howControl && <div className="relative mb-3 border-b border-border pb-3">{howControl}</div>}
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

        <PopularCityChips onPick={handleCityPick} />

        {savedCity && (
          <Button type="button" variant="outlined" className="w-full mb-3" onClick={() => handleCityPick(savedCity)}>
            {t("use_saved_city", { city: cityLabel(savedCity) })}
          </Button>
        )}


        <LocationNearMe onClick={handleGeo} pending={geoLoading} pendingLabel={t("geo_loading")}
          label={t("geo_button")} className="mb-3" testId="location-modal-near-me" />
        {/* Beside the button it answers, not up under the city field (24/12). */}
        {(geoError || denied) && (
          <InlineMessage className="-mt-1 mb-3 text-center">
            {geoError || t("geo_denied")}
          </InlineMessage>
        )}

        <Pressable
          type="button"
          onClick={onClearLocation ? () => { onClearLocation(); onClose(); } : onClose}
          className="w-full flex items-center justify-center text-sm text-fg-muted hover:text-primary transition-colors min-h-touch px-4 py-3"
        >
          {t(onClearLocation ? "clear_location" : "skip")}
        </Pressable>
      </div>
    </div>
  );
}
