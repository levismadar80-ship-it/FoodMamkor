/**
 * Module:   map-tiles/coverage
 * Purpose:  Which tiles our own basemap holds: the region at far zooms,
 *           Israel and its surroundings from z12. A tile is 512 CSS px, so
 *           its z is one less than the zoom Leaflet shows (zoomOffset -1).
 * Does NOT: draw or store tiles (render.mjs, pack.mjs).
 * History:  MEH-953 (creation).
 */
// The maps on the site do not zoom out further (minZoom in basemap.js).
export const MIN_ZOOM = 5;
// The deepest zoom drawn. Leaflet enlarges it beyond that (maxNativeZoom in
// frontend/lib/basemap.js); the images are 2x, so one step more is still sharp.
export const MAX_ZOOM = 15;
/** Tiles per side of one browser drawing. */
export const META = 4;

// [west, south, east, north]
const REGION_WIDE = [10, 15, 60, 50];
const REGION = [31, 27.5, 39, 35.5];
// Wide enough to fill a 2560px screen at that zoom, so no border, road or sea
// stops at the edge of the drawn area.
const FAR = { 5: REGION_WIDE, 6: [21, 21, 49, 43], 7: [27, 25, 43, 39], 11: [33.8, 29.2, 36.4, 33.6] };
const boxFor = (z) => FAR[z] ?? REGION;

// Where people can open a street-level map: Israel, the Golan, Judea and
// Samaria and Gaza, with a few km around. [lng, lat], north-west first.
const NEAR = [
  [34.85, 33.2], [35.4, 33.2], [35.5, 33.42], [36.0, 33.42], [36.0, 32.65], [35.7, 32.55],
  [35.68, 31.7], [35.6, 31.2], [35.55, 30.85], [35.3, 30.3], [35.12, 29.4], [34.82, 29.4],
  [34.78, 29.55], [34.12, 31.1], [34.08, 31.4], [34.45, 31.95], [34.75, 32.6],
];
const NEAR_BOX = [34.08, 29.4, 36.0, 33.42];

export const lngToX = (lng, z) => ((lng + 180) / 360) * 2 ** z;
export const latToY = (lat, z) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
export const xToLng = (x, z) => (x / 2 ** z) * 360 - 180;
export const yToLat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

function inside(lng, lat) {
  let hit = false;
  for (let i = 0, j = NEAR.length - 1; i < NEAR.length; j = i++) {
    const [xi, yi] = NEAR[i];
    const [xj, yj] = NEAR[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The tile grid of one zoom: x0, y0 and its size in tiles. */
export function gridFor(z) {
  const [w, s, e, n] = z > 11 ? NEAR_BOX : boxFor(z);
  const last = 2 ** z - 1;
  const clamp = (v) => Math.max(0, Math.min(last, Math.floor(v)));
  const x0 = clamp(lngToX(w, z));
  const y0 = clamp(latToY(n, z));
  return { x0, y0, w: clamp(lngToX(e, z)) - x0 + 1, h: clamp(latToY(s, z)) - y0 + 1 };
}

export function covers(z, x, y) {
  const g = gridFor(z);
  if (x < g.x0 || y < g.y0 || x >= g.x0 + g.w || y >= g.y0 + g.h) return false;
  if (z <= 11) return true;
  // Any corner or the centre inside the area keeps the tile.
  return [[0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0.5]].some(([dx, dy]) => inside(xToLng(x + dx, z), yToLat(y + dy, z)));
}

/** Every drawing to make, as { z, x, y } of its top-left tile. */
export function drawings() {
  const jobs = [];
  for (let z = MIN_ZOOM; z <= MAX_ZOOM; z += 1) {
    const g = gridFor(z);
    for (let y = g.y0 - (g.y0 % META); y < g.y0 + g.h; y += META)
      for (let x = g.x0 - (g.x0 % META); x < g.x0 + g.w; x += META) {
        let any = false;
        for (let i = 0; i < META * META && !any; i += 1) any = covers(z, x + (i % META), y + Math.floor(i / META));
        if (any) jobs.push({ z, x, y });
      }
  }
  return jobs;
}
