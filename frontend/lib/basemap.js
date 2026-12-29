// @ts-check
/**
 * Module:   basemap
 * Purpose:  The one background of every map on the site: our own quiet tiles
 *           (site colours, place names in the page's language), and the plain
 *           OpenStreetMap tiles they fall back to when ours do not load.
 * Touches:  nothing. The caller hands the result to Leaflet.
 * Does NOT: draw tiles (scripts/map-tiles/) or serve them
 *           (infra/cloudflare/image-cache/worker.js).
 * Related:  app/globals.css `.basemap-own` / `.basemap-osm` (dark mode).
 * History:  MEH-953 (creation).
 */

import { R2_IMAGE_HOST } from "./cloudinary";
import { languageOf } from "../i18n/languages.js";

const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
// Bump with the folder scripts/map-tiles/pack.mjs writes: a tile is cached for
// a year, so new drawings need a new address.
const VERSION = "v1";
/** The soft shadow under every pin and cluster, so it lifts off this ground. */
export const PIN_SHADOW = "0 3px 9px rgba(30,45,38,0.36)";
/** Deepest Leaflet zoom drawn per language; Leaflet enlarges it beyond that. */
const DEEPEST = { he: 16, en: 15 };

/**
 * Our tiles for one page language. A tile is 512px on screen, hence the offset.
 * @param {string} locale
 */
export function ownBasemap(locale) {
  const lang = languageOf(locale).closest;
  return {
    url: `${R2_IMAGE_HOST}/tiles/${VERSION}/${lang}/{z}/{x}/{y}.webp`,
    options: {
      attribution: `<a href="https://openfreemap.org">OpenFreeMap</a> <a href="https://www.openmaptiles.org/">&copy; OpenMapTiles</a> ${OSM_CREDIT}`,
      className: "basemap-own",
      tileSize: 512,
      zoomOffset: -1,
      minZoom: 6,
      maxZoom: 18,
      maxNativeZoom: DEEPEST[lang],
    },
  };
}

/**
 * OpenStreetMap's own tiles, shown only when ours do not load.
 * @type {{ url: string, options: import("leaflet").TileLayerOptions }}
 */
export const OSM_BASEMAP = {
  url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  options: {
    attribution: OSM_CREDIT,
    className: "basemap-osm",
    minZoom: 6,
    maxZoom: 18,
    // MEH-3077: OSM answers 403 to a tile with no Referer; set on the <img>,
    // this wins over any page-level policy.
    referrerPolicy: "strict-origin-when-cross-origin",
  },
};

/**
 * Leaflet handlers that call `onGiveUp` once our tiles do not load. Judged per
 * batch (Leaflet's `load`: every tile on screen came or failed): most of it
 * failed, so ours are down, on the first view or an hour later. One lost tile
 * on a weak connection does not change the map.
 * @param {() => void} onGiveUp
 */
export function basemapWatch(onGiveUp) {
  let came = 0;
  let lost = 0;
  let everCame = false;
  let done = false;
  const giveUp = () => {
    if (done) return;
    done = true;
    onGiveUp();
  };
  return {
    tileload: () => {
      came += 1;
      everCame = true;
    },
    tileerror: () => {
      lost += 1;
      // Three failures and nothing else: no reason to wait for the rest.
      if (came === 0 && lost >= 3) giveUp();
    },
    load: () => {
      if (lost > came && (lost > 1 || !everCame)) giveUp();
      came = 0;
      lost = 0;
    },
  };
}

/**
 * Puts the background on a plain Leaflet map (/map), with the same switch.
 * @param {typeof import("leaflet")} L
 * @param {import("leaflet").Map} map
 * @param {string} locale
 */
export function addBasemap(L, map, locale) {
  const own = ownBasemap(locale);
  const layer = L.tileLayer(own.url, own.options);
  layer.on(
    // After Leaflet's own `load` step ends: it reads the layer's map right
    // after the event, and a layer removed inside it has none (MEH-4467).
    basemapWatch(() => queueMicrotask(() => {
      map.removeLayer(layer);
      L.tileLayer(OSM_BASEMAP.url, OSM_BASEMAP.options).addTo(map);
    })),
  );
  layer.addTo(map);
}

/**
 * Leaflet makes the map itself a Tab stop (the arrow keys move it) and gives it
 * no role and no name, so a screen reader reads nothing on it. Every map gets
 * both here (MEH-4467).
 * @param {{ getContainer?: () => HTMLElement } | null | undefined} map
 * @param {string} name
 */
export function nameMap(map, name) {
  const el = map?.getContainer?.();
  if (!el) return;
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", name);
}
