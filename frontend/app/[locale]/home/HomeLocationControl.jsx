// @ts-check
/**
 * Module:   HomeLocationControl
 * Purpose:  The home page's ONE place that asks where the visitor is
 *           (MEH-3080, 11/12): a short row, «איפה אתם?» with a city button and
 *           «קרוב אליי». Either one changes the businesses list. Placed right
 *           under the hero, at the top of the screen (ADR-046 row 3, Sapir
 *           12/12): the filter that changes everything below it comes first.
 * Touches:  nothing itself. The city button opens the page's LocationModal or
 *           applies the saved city (use-home-page handleDeliveryCta); «קרוב
 *           אליי» is use-home-page handleNearMe (MEH-41 / MEH-1269 browser
 *           geolocation, unchanged).
 * Does NOT: clear a location (the ActiveFilterChip under the filter row does),
 *           filter by delivery day (DeliveryDayRow) or keep any state.
 * Related:  HomeClient.jsx (the place and the wiring), ADR-046.
 * History:  Until MEH-3080 the same question was asked three times: two chips
 *           in the hero («קרוב אליי», «משלוחים אליי») and a banner that slid in
 *           seconds after the page loaded (LocationBanner, MEH-41 / MEH-2634).
 *           The chips' handlers moved here unchanged; the banner is gone.
 */
"use client";

import { Crosshair, MapPin, Truck } from "@phosphor-icons/react";
import { useTranslations } from "next-intl";
import ButtonSpinner from "@/components/ButtonSpinner";
import Pressable from "@/components/ui/Pressable";

// The filter row's chip look (HomeProducersGrid «סינון»), so the two rows read
// as one set of controls over the list. 44px tall: a tap target on its own.
// max-w-full + a truncating label: a long saved city name never pushes the
// button past the row (44-text-scale.spec.ts reads it at 200% text).
const BUTTON = "inline-flex max-w-full items-center gap-1.5 whitespace-nowrap px-3 min-h-11 rounded-md text-sm font-medium border transition disabled:opacity-50";
const IDLE = "bg-surface text-text border-border hover:border-primary hover:text-primary";
const ACTIVE = "bg-green-50 text-primary border-primary";

/**
 * @param {{
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: () => void,
 *   onCity: () => void,
 *   onPickCity: () => void,
 *   inPanel?: boolean,
 * }} props
 *   cityActive — the city the list is filtered to (delivers there), if any.
 *   userCity — the city saved on this device; one tap applies it.
 *   onCity — applies the saved city, or opens the picker when none is saved
 *     (use-home-page handleDeliveryCta, MEH-1643).
 *   onPickCity — opens the picker: the tap while a list city is in use, to change it.
 *   inPanel — drawn inside HomeLocationChip's panel: no «איפה אתם?» line
 *     (the chip asks it), the buttons one under the other (Sapir 13/12).
 */
export default function HomeLocationControl({ geoLoading = false, geoActive = false, cityActive = null, userCity = null, onNearMe, onCity, onPickCity, inPanel = false }) {
  const t = useTranslations("home.location");
  const city = cityActive || userCity;
  return (
    <div
      role="group"
      aria-label={t("group_label")}
      className={inPanel ? "flex flex-col items-stretch gap-2" : "mb-3 flex flex-wrap items-center justify-center gap-2"}
      data-testid="home-location-control"
    >
      {/* Below sm the label gets its own line, so the two buttons always share
          one line whatever the city button says. Otherwise «משלוח לעיר שלי»
          (the server's render) wraps «קרוב אליי» to a second line at 390px and
          «משלוח לחיפה» (after hydration, ?city=) does not: the list under the
          row jumped 52px on a filtered link (64-home-filtered-link-no-swap). */}
      {/* In the chip's panel (HomeLocationChip) the chip already asks it. */}
      {!inPanel && (
        <span className="inline-flex basis-full justify-center items-center gap-1 text-sm text-fg-muted sm:basis-auto" aria-hidden="true">
          <MapPin size={16} weight="bold" />
          {t("label")}
        </span>
      )}
      <Pressable
        // With no list city yet and none saved, or to change the one in use,
        // it opens the city picker; with a saved city it applies it.
        onClick={cityActive ? onPickCity : onCity}
        aria-haspopup={cityActive || !userCity ? "dialog" : undefined}
        // The in-use state is said, not only coloured (WCAG 1.4.1, MEH-3080 review).
        aria-pressed={Boolean(cityActive)}
        data-active={cityActive ? "" : undefined}
        data-testid="home-location-city"
        className={`${BUTTON} ${cityActive ? ACTIVE : IDLE}`}
      >
        <Truck size={16} weight="bold" aria-hidden="true" className="shrink-0" />
        <span className="min-w-0 truncate">{city ? t("city_set", { city }) : t("city")}</span>
      </Pressable>
      <Pressable
        onClick={onNearMe}
        disabled={geoLoading}
        aria-pressed={Boolean(geoActive)}
        data-active={geoActive ? "" : undefined}
        data-testid="home-location-near-me"
        className={`${BUTTON} ${geoActive ? ACTIVE : IDLE}`}
      >
        {geoLoading ? <ButtonSpinner size={16} /> : <Crosshair size={16} weight="bold" aria-hidden="true" className="shrink-0" />}
        {geoLoading ? t("searching") : t("near_me")}
      </Pressable>
    </div>
  );
}
