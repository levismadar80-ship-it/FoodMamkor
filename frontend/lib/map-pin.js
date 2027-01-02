// @ts-check
/**
 * Module:   map-pin
 * Purpose:  The round pin of every map on the site, in one place: the home
 *           preview and a business page's map draw all of their pins from it,
 *           the full map its pickup-point pins. The full map's main pin
 *           (photo, badge, selected state) and its group of one business are
 *           drawn in MapComponent.
 * Does NOT: pick the color or the glyph (styleForProducer in
 *           lib/category-registry.js), escape text (nothing a business wrote
 *           goes through here; MapComponent escapes its photo pin itself), or
 *           load the clustering engine: a business page must not ship it.
 * Related:  lib/marker-glyph.js (the glyph's SVG), lib/basemap.js (PIN_SHADOW),
 *           components/{MapComponent,MiniMap,HomepageMiniMap}.jsx ·
 *           scripts/checks/one-owner-per-job.json (job `map-marker`)
 * History:  MEH-4467 (creation: the disc and its icon were written three times).
 */
import L from "leaflet";
import { PIN_SHADOW } from "@/lib/basemap";
import { COLOR } from "@/lib/color-tokens";

/**
 * A round pin as the HTML string Leaflet asks for (Tailwind can't reach it).
 * Filled with `color` for a business, or `hollow`, a colored line on white,
 * for a pickup point or a market stand.
 * @param {{ size: number, color: string, glyph: string, hollow?: boolean, lineWidth?: number, lineStyle?: "solid" | "dashed", shadow?: string }} pin
 */
export function discHtml({ size, color, glyph, hollow = false, lineWidth = 2, lineStyle = "solid", shadow = PIN_SHADOW }) {
  return `<div style="
        width:${size}px;height:${size}px;border-radius:50%;
        background:${hollow ? COLOR.surface : color};
        border:${lineWidth}px ${lineStyle} ${hollow ? color : COLOR.surface};
        box-shadow:${shadow};
        display:flex;align-items:center;justify-content:center;
        transition:all 0.18s ease-out;
      ">${glyph}</div>`;
}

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
