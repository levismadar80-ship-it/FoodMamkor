// @ts-check
/**
 * Module:  map-focus-pan
 * Purpose: Move the phone map so that a pin reached with the keyboard is not
 *          under the sheet or the picked business's card (MEH-4467).
 */
import { prefersReducedMotion } from "@/lib/reduced-motion";

/** Room kept between a pin and what covers the foot of the phone map (MEH-2843). */
export const PIN_CLEARANCE = 24;

/**
 * What covers the foot of the map on a phone: the picked business's card, which
 * floats above the sheet (MEH-3119), else the sheet. Not drawn on desktop.
 */
export function mapCover() {
  return document.querySelector('[data-testid="map-selected-card"]') ?? document.querySelector('[data-testid="map-bottom-sheet"]');
}

/**
 * Leaflet brings a pin that gets the keyboard focus inside the map's box, but
 * on a phone the sheet covers the lower part of that box, so the focused pin
 * could sit wholly under it (WCAG 2.4.11, MEH-4467). This moves the map so the
 * pin is above the cover. A pin focused by a finger or a mouse is left alone:
 * moving it between the press and the release would lose the tap.
 *
 * Leaflet's own move (`autoPanOnFocus`) has just started when this runs. Ours
 * replaces it, so it also carries the sideways part, and `markOurs` is called
 * twice: starting our move ends Leaflet's at once, and that end uses up the
 * first mark. Always animated: an instant `panBy` leaves Leaflet's move running.
 *
 * @param {import("leaflet").Map} map
 * @param {EventTarget | null} target what received the focus
 * @param {() => void} markOurs says that the next `moveend` is not the visitor's
 */
export function liftFocusedPin(map, target, markOurs) {
  const icon = target instanceof Element ? target.closest(".leaflet-marker-icon") : null;
  const covered = mapCover()?.getBoundingClientRect();
  if (!icon?.matches(":focus-visible") || !covered?.height) return;
  const pin = icon.getBoundingClientRect();
  const under = pin.bottom - (covered.top - PIN_CLEARANCE);
  if (under <= 0) return;
  const box = map.getContainer().getBoundingClientRect();
  const sideways = Math.min(0, pin.left - box.left) + Math.max(0, pin.right - box.right);
  markOurs();
  map.panBy([sideways, under], { animate: true, duration: prefersReducedMotion() ? 0.01 : 0.25 });
  markOurs();
}
