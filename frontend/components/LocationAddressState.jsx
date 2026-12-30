// @ts-check
/**
 * Module:   LocationAddressState
 * Purpose:  What a location's form says and shows about its address: found, not
 *           found, or the town changed; with the map whose pin can be dragged.
 * Touches:  no server call; LocationsEditor holds the values.
 */
import { useLayoutEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { CheckCircle } from "@phosphor-icons/react";
// Leaflet touches `window` at import time, so the confirmation map is loaded
// client-side only. REUSES: RegisterProducerClient.jsx:24 — same dynamic import
// for the same component in the same confirmation role.
// MEH-4452: MiniMapLazy reserves the map's box in the server HTML, so the
// map's late arrival moves nothing below it.
import MiniMap from "@/components/MiniMapLazy";

// Street-level framing for an "is this the right spot?" check, matching the
// register confirmation. MiniMap's own default (neighbourhood) is for reading a
// business page, not for verifying a pin. MEH-1808 added the prop.
const ADDRESS_CONFIRM_ZOOM = 16;
// MEH-2944: the whole town in view, when the pin starts at its centre.
const TOWN_ZOOM = 14;

// MEH-1936 — the address field's three mutually exclusive states, keyed on
// whether the text in the field has coordinates attached to it:
//
//   no address           → nothing (the field's own hint already covers it)
//   address, no coords   → the fallback line, and a map on the town's centre
//   coords               → confirmation line + a street-level map
//
// MEH-2944: the pin can be dragged on both maps, and they are one element, so
// the first drag (which turns the second state into the third) does not
// replace the map under her finger. Before a drag, the pin on the town's centre
// writes nothing: saving then stores that same centre, as «משוער» (the
// server's _fill_centroid_when_unpinned). The coordinate fields below stay, for
// whoever cannot drag.
//
// Same state machine as the register step (RegisterProducerClient.jsx:1083-1130)
// because it is the same question being asked of the same person. Extracted as
// its own component rather than a nested ternary inline: it is the one branch
// in this form with three arms, and the flat `if` chain reads as the states it
// models.
//
// The unresolved line is deliberately NOT error-styled and does NOT gate save.
// `lat`/`lng` stay nullable in LocationInputSchema, and a moshav with no street
// number is a legitimate row, not a mistake — Baymard's documented
// address-validator anti-pattern, quoted in AddressSearch.jsx:29-31.
/**
 * @param {{ geocoded: boolean, unresolved: boolean, townMoved: boolean, confirmLabel: string,
 *   pin: { lat: number, lng: number } | null, pinDragged: boolean, mapKey: string,
 *   onPinDrag: (pos: { lat: number, lng: number }) => void, name: string }} props
 */
export default function LocationAddressState({ geocoded, unresolved, townMoved, confirmLabel, pin, pinDragged, mapKey, onPinDrag, name }) {
  const tForm = useTranslations("settings.locations.form");

  // The lines above the map change length when the pin is dropped (the warning
  // becomes one short line), which would slide the map from under her finger:
  // 49px on a phone. The page scrolls by the same amount, so the map stays put.
  const mapBox = useRef(/** @type {HTMLDivElement | null} */ (null));
  const topAtDrop = useRef(/** @type {number | null} */ (null));
  useLayoutEffect(() => {
    if (topAtDrop.current === null || !mapBox.current) return;
    const moved = mapBox.current.getBoundingClientRect().top - topAtDrop.current;
    topAtDrop.current = null;
    if (moved !== 0) window.scrollBy({ top: moved, behavior: "instant" });
  }, [pin]);

  if (!geocoded && !unresolved && !townMoved) return null;

  // The caption is CONDITIONAL on there being something to name. A row whose
  // coordinates were typed by hand, with no address and no town yet, has
  // nothing to caption: the unguarded version rendered "המיקום זוהה: " with a
  // dangling colon. The map is the useful half and still renders.
  let problem = "address_unresolved";
  if (townMoved) problem = "address_town_moved";
  else if (pin) problem = "address_unresolved_map";
  let caption = "";
  if (pinDragged) caption = tForm("address_pin_adjusted");
  else if (confirmLabel !== "") caption = tForm("address_confirmed", { location: confirmLabel });

  return (
    <div data-testid={geocoded ? "location-address-confirm" : undefined}>
      {geocoded && caption !== "" && (
        <p className="inline-flex items-center gap-1.5 text-sm text-primary text-start" role="status">
          <CheckCircle size={16} weight="fill" aria-hidden="true" className="shrink-0" />
          <span data-testid="location-address-confirm-label">{caption}</span>
        </p>
      )}
      {!geocoded && (
        <p
          data-testid="location-address-unresolved"
          role="status"
          // MEH-2931: a fact the owner must act on, not a footnote.
          className="text-xs text-warning-800 bg-warning-50 border border-warning-200 rounded-md px-3 py-2 text-start"
        >
          {/* No map (the town has no known centre) → the line points at the fields. */}
          {tForm(problem)}
        </p>
      )}
      {pin && (
        <>
          {!pinDragged && (
            <p className="mt-2 text-xs text-fg-muted text-start" data-testid="location-pin-hint">
              {tForm("address_pin_drag_hint")}
            </p>
          )}
          <div ref={mapBox} className="mt-2 overflow-hidden rounded-md">
            {/* No Waze/Google pills: "navigate to your own shop" means nothing
                in an edit form. Opt-in props from MEH-1808 / MEH-2182. */}
            <MiniMap
              key={mapKey}
              lat={pin.lat}
              lng={pin.lng}
              name={name}
              zoom={geocoded ? ADDRESS_CONFIRM_ZOOM : TOWN_ZOOM}
              showNavigation={false}
              draggableMarker
              compact
              onMarkerDragEnd={(pos) => {
                topAtDrop.current = mapBox.current?.getBoundingClientRect().top ?? null;
                onPinDrag(pos);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
