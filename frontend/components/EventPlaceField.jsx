// @ts-check
"use client";

/**
 * Module:   EventPlaceField
 * Purpose:  «מיקום האירוע»: one of the business's saved points, folded to the
 *           one picked, or another address typed by hand. With no saved point
 *           there is nothing to pick, so only the city and address fields show.
 * Touches:  GET /producers/me/locations, or the admin's twin
 *           GET /admin/producers/{id}/locations. Never writes them.
 * Does NOT: own the event's location, city or pin (EventForm's state), or
 *           validate them. A failed read is silent and leaves the plain fields:
 *           the list is a convenience, not a step.
 * Related:  components/EventForm.jsx, ui/ChoiceDisclosure.jsx,
 *           components/AddressSearch.jsx, components/CitySearch.jsx.
 * History:  MEH-2932 (saved points, in EventForm); MEH-4467, 23/12/2026
 *           (moved here, and folded to the picked point).
 */

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import api from "@/lib/api";
import { addressLine } from "@/lib/address-line";
import { pickupPointLine } from "@/lib/pickup-point-name";
import AddressSearch from "@/components/AddressSearch";
import CitySearch from "@/components/CitySearch";
import ChoiceDisclosure from "@/components/ui/ChoiceDisclosure";
import ListLoadError from "@/components/ui/ListLoadError";
import { usePinTown } from "@/lib/use-pin-town";
import { uiNames } from "@/components/ui/UiNames";

export const EVENT_PLACE_ID = "event-place";
const OTHER = "other";

/**
 * @typedef {{ id: string, label?: string | null, address?: string | null, city?: string | null,
 *   lat?: number | null, lng?: number | null, location_precision?: string | null }} SavedLocation
 * @typedef {{ location: string, city: string, lat: number | null, lng: number | null }} EventPlace
 */

/**
 * What a saved point lends the event. MEH-4423: an «משוער» point is a private
 * address (a home kitchen), and the event page prints its location and pins it,
 * so such a point lends its name and town only, never the street or the pin.
 * A point with no pin clears the previous one instead of inheriting it.
 * @param {SavedLocation} loc @param {EventPlace} current @returns {EventPlace}
 */
function placeFrom(loc, current) {
  const exact = (loc.location_precision ?? "exact") === "exact";
  return {
    location: (exact ? loc.address : null) || loc.label || loc.city || current.location,
    city: loc.city || current.city,
    lat: exact ? (loc.lat ?? null) : null,
    lng: exact ? (loc.lng ?? null) : null,
  };
}

/**
 * The saved points and what is picked. `choice`: "" = nothing yet (the form
 * does not choose for her), a point's id, or "other" = an address of her own.
 * @param {{ adminProducerId: string | null, hasPlace: boolean }} args
 *   hasPlace: the event already has a place (an edit, a copy), so its address
 *   is shown and never hidden behind a closed row.
 */
export function useEventPlace({ adminProducerId, hasPlace }) {
  const [saved, setSaved] = useState(/** @type {SavedLocation[]} */ ([]));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [choice, setChoice] = useState(hasPlace ? OTHER : "");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get(adminProducerId ? `/admin/producers/${adminProducerId}/locations` : "/producers/me/locations")
      .then((r) => {
        if (cancelled) return;
        setSaved(Array.isArray(r.data) ? r.data : []);
        setFailed(false);
      })
      .catch(() => {
        if (cancelled) return;
        setSaved([]);
        setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [adminProducerId, attempt]);

  const picked = saved.find((loc) => loc.id === choice) ?? null;
  // A picked point with no city still needs one, so its fields stay on screen.
  const fieldsShown = saved.length === 0 || choice === OTHER || Boolean(picked && !picked.city?.trim());
  return {
    saved,
    /** Her points did not load: an address can still be typed, and she is told why there is no list. */
    failed,
    retry: () => setAttempt((n) => n + 1),
    choice,
    setChoice,
    open,
    setOpen,
    picked,
    fieldsShown,
    /** Typing over an address means it is no longer that saved point. */
    markEdited: () => setChoice(OTHER),
  };
}

/** No map point: what a typed town or address leaves (MEH-4467). */
const NO_PIN = { lat: null, lng: null };

/** @param {{ state: ReturnType<typeof useEventPlace>, value: EventPlace, onChange: (patch: Partial<EventPlace>) => void, error?: string }} props */
function AddressFields({ state, value, onChange, error }) {
  const t = useTranslations("sweep_tail.event_new");
  // MEH-4467: the map point, and the last whole town she had under it. A new
  // point (a suggestion, a saved place) starts from the town shown with it.
  const townMoves = usePinTown({ ...value, address: value.location });
  const edit = (/** @type {Partial<EventPlace>} */ patch) => {
    state.markEdited();
    onChange(patch);
  };
  return (
    <>
      <div>
        <label htmlFor="city" className="block text-sm font-medium text-text mb-1">
          {t("field_city_label")}
          <span className="text-error" aria-hidden="true">{" *"}</span>
        </label>
        <CitySearch
          id="city"
          required
          value={value.city}
          // MEH-4467: a known town other than the one the map point was set
          // in is another place, so the point goes. CitySearch reports every
          // keystroke: only a whole known town counts, and filling in an empty
          // town (a saved point with none) keeps its point.
          onChange={(/** @type {string} */ city, /** @type {{ known?: boolean } | undefined} */ meta) => {
            edit({ city, ...townMoves(city, meta) });
          }}
          placeholder={t("field_city_placeholder")}
          aria-describedby={error ? "city-error" : undefined}
          aria-invalid={error ? true : undefined}
        />
        {error && (
          <span id="city-error" className="text-xs text-error mt-1 block">
            {uiNames(error)}
          </span>
        )}
      </div>
      <div>
        <label htmlFor="location" className="block text-sm font-medium text-text mb-1">
          {t("field_location_label")}
        </label>
        {/* MEH-1404: free text is allowed; the pin is set only by a suggestion. */}
        <AddressSearch
          id="location"
          value={value.location}
          // MEH-4467: a typed address is not the suggestion that set the pin.
          onChange={(/** @type {string} */ location) => edit(location === value.location ? { location } : { location, ...NO_PIN })}
          onSelect={(/** @type {any} */ found) =>
            edit({
              // Nothing to call it: what she typed stays.
              ...(found.street || found.displayName ? { location: found.street || found.displayName } : {}),
              lat: found.lat ?? null,
              lng: found.lng ?? null,
            })
          }
          placeholder={t("field_location_simple_placeholder")}
        />
      </div>
    </>
  );
}

/**
 * @param {{
 *   state: ReturnType<typeof useEventPlace>,
 *   value: EventPlace,
 *   onChange: (patch: Partial<EventPlace>) => void,
 *   error?: string,
 * }} props
 */
export default function EventPlaceField({ state, value, onChange, error }) {
  const t = useTranslations("sweep_tail.event_new");
  const tLocations = useTranslations("settings.locations");
  const { saved, choice, picked, fieldsShown } = state;
  const options = [
    ...saved.map((loc) => ({
      key: loc.id,
      id: `saved-location-${loc.id}`,
      testId: `event-saved-location-${loc.id}`,
      label: pickupPointLine(loc),
    })),
    { key: OTHER, id: "saved-location-other", testId: "event-saved-location-other", label: t("saved_location_other") },
  ];
  // The closed row says what will be published, not what the row holds.
  const summaryOf = () => {
    if (choice === OTHER) return { label: t("saved_location_other") };
    if (!picked) return null;
    const label = picked.label?.trim() || value.location;
    const line = addressLine(value.location === label ? "" : value.location, value.city);
    return { label, hint: line === label ? null : line };
  };

  return (
    <>
      {saved.length > 0 && (
        <ChoiceDisclosure
          id={EVENT_PLACE_ID}
          data-testid="event-saved-locations"
          legend={t("saved_location_legend")}
          required
          options={options}
          value={choice}
          summary={summaryOf()}
          placeholder={t("saved_location_placeholder")}
          open={state.open}
          onOpenChange={state.setOpen}
          onChange={(key) => {
            state.setChoice(key);
            const loc = saved.find((row) => row.id === key);
            // «Another address» keeps what is already typed.
            onChange(loc ? placeFrom(loc, value) : {});
          }}
          error={fieldsShown ? undefined : error}
        />
      )}
      {state.failed && <ListLoadError inline message={tLocations("load_failed")} onRetry={state.retry} testId="event-locations-error" />}
      {fieldsShown && <AddressFields state={state} value={value} onChange={onChange} error={error} />}
    </>
  );
}
