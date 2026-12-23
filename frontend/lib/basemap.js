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
  const lang = locale === "en" ? "en" : "he";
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
 * Leaflet handlers that call `onGiveUp` once, when more of our tiles failed
 * than loaded. One lost tile on a weak connection does not change the map.
 * @param {() => void} onGiveUp
 */
export function basemapWatch(onGiveUp) {
  let balance = 0;
  let done = false;
  return {
    tileload: () => {
      balance += 1;
    },
    tileerror: () => {
      balance -= 1;
      if (balance >= 0 || done) return;
      done = true;
      onGiveUp();
    },
  };
}
