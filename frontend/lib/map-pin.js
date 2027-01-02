// @ts-check
/**
 * Module:   map-pin
 * Purpose:  The round pin of every map on the site, in one place: the home
 *           preview and a business page's map draw all of their pins from it,
 *           the full map its pickup-point pins. The full map's main pin
 *           (photo, badge, selected state) and its group of one business are
 *           in lib/map-marks.js, with the disc itself.
 * Does NOT: pick the color or the glyph (styleForProducer in
 *           lib/category-registry.js), escape text (nothing a business wrote
 *           goes through here; lib/map-marks.js escapes its photo pin itself), or
 *           load the clustering engine: a business page must not ship it.
 * Related:  lib/marker-glyph.js (the glyph's SVG), lib/basemap.js (PIN_SHADOW),
 *           components/{MapComponent,MiniMap,HomepageMiniMap}.jsx ·
 *           scripts/checks/one-owner-per-job.json (job `map-marker`)
 * History:  MEH-4467 (creation: the disc and its icon were written three times).
 */
import L from "leaflet";

export { discHtml } from "@/lib/map-marks";

/**
 * The Leaflet icon around a pin's HTML, centered on its point.
 * @param {string} html
 * @param {{ size: number, className: string, move?: { dx: number, dy: number } }} options
 *   `move`: where the pin is drawn relative to its point. A tooltip then opens
 *   from the pin, not from the bare point beside it.
 */
export function pinIcon(html, { size, className, move }) {
  return L.divIcon({
    html,
    className,
    iconSize: [size, size],
    iconAnchor: [size / 2 - (move?.dx ?? 0), size / 2 - (move?.dy ?? 0)],
    ...(move ? { tooltipAnchor: [move.dx, move.dy] } : {}),
  });
}

/**
 * Put a pin on a map that is driven by hand (the full map). A react-leaflet
 * map uses its own <Marker icon={…}>.
 * @param {[number, number]} at @param {import("leaflet").MarkerOptions} options
 */
export const placePin = (at, options) => L.marker(at, options);

/**
 * Leaflet gives a pin a tab stop and role="button" but opens it on a mouse
 * click only. This adds the two keys a button answers to (ARIA button pattern).
 * Space would scroll the page, and a held key would open the pin again and again.
 * @param {import("leaflet").Evented} pin a marker, or a cluster group with its own event names
 * @param {(event: any) => void} open
 * @param {{ event?: string, keys?: string[] }} [options]
 */
export function openOnKeys(pin, open, { event = "keydown", keys = ["Enter", " "] } = {}) {
  pin.on(event, (/** @type {any} */ e) => {
    const key = e.originalEvent;
    if (!key || !keys.includes(key.key)) return;
    key.preventDefault();
    if (!key.repeat) open(e);
  });
}
