// @ts-check
/**
 * Module:   mini-map-points
 * Purpose:  The Leaflet-free half of MiniMap: which points it draws, where it
 *           centres, and whether it shows the Waze / Google row. MiniMap and
 *           its SSR placeholder (MiniMapLazy) both read these, so the box the
 *           placeholder reserves is decided by the same code as the map.
 * Does NOT: import Leaflet or react-leaflet (it must load on the server).
 * Related:  components/MiniMap.jsx · components/MiniMapLazy.jsx
 * History:  MEH-4452 — moved out of MiniMap.jsx so the placeholder can tell,
 *           before the map's chunk arrives, whether the map renders at all and
 *           how tall it is (CLS 0.111 on /golden-rescue, run 48082549889).
 */
import { CoordSchema } from "@/lib/schemas";
import { coordsNavLinks } from "@/lib/nav-links";

// The inline map's frame height in px — MiniMap draws it, MiniMapLazy's
// placeholder reserves it. One number, so the two cannot drift.
export const MINI_MAP_HEIGHT = 300;

/** @param {unknown} lat @param {unknown} lng */
export function isUsableCoord(lat, lng) {
  return (
    lat != null && lng != null && !Number.isNaN(Number(lat)) && !Number.isNaN(Number(lng))
  );
}

// Rule 19: coordinates are Zod-checked before they reach any Leaflet call, so a
// single malformed row can never NaN the whole viewport — it is dropped and the
// remaining points still frame correctly.
/** @param {unknown} locations @returns {any[]} */
export function toUsablePoints(locations) {
  if (!Array.isArray(locations)) return [];
  return locations
    .map((loc) => {
      const check = CoordSchema.safeParse({ lat: loc?.lat, lng: loc?.lng });
      return check.success ? { ...loc, lat: check.data.lat, lng: check.data.lng } : null;
    })
    .filter(Boolean);
}

/**
 * MEH-4423: true when the navigation target is the business's own «משוער»
 * point (a home) — its pin is a ~1 km area, not a door.
 * @param {{ lat?: number|string, lng?: number|string, precision?: string } | null} primary
 * @param {{ lat: number, lng: number }} center
 */
export function isApproximateTarget(primary, center) {
  if (!primary || (primary.precision ?? "exact") === "exact") return false;
  return Number(primary.lat) === center.lat && Number(primary.lng) === center.lng;
}

/**
 * Initial camera + navigation target. The caller's own lat/lng when usable,
 * else the `is_primary` row, else null (STRICT, Sapir 02/09: never "the first
 * point" — points[] is in arbitrary DB row order).
 * @param {any[]} points  toUsablePoints(locations)
 * @param {unknown} lat
 * @param {unknown} lng
 */
export function resolveMiniMapCenter(points, lat, lng) {
  const primaryPoint = points.find((point) => point.is_primary === true) ?? null;
  const centerPoint = isUsableCoord(lat, lng)
    ? { lat: Number(lat), lng: Number(lng) }
    : primaryPoint;
  return { primaryPoint, centerPoint };
}

/**
 * What MiniMap will render for these props, without rendering it: null when it
 * renders nothing, else whether the Waze / Google row shows and its links.
 * @param {{ lat?: unknown, lng?: unknown, locations?: unknown, showNavigation?: boolean }} props
 * @returns {null | { navLinks: { waze: string, google: string } | null }}
 */
export function miniMapShell({ lat, lng, locations, showNavigation = true }) {
  const { primaryPoint, centerPoint } = resolveMiniMapCenter(toUsablePoints(locations), lat, lng);
  if (!centerPoint) return null;
  const showNav = showNavigation && !isApproximateTarget(primaryPoint, centerPoint);
  return { navLinks: showNav ? coordsNavLinks(centerPoint.lat, centerPoint.lng) : null };
}
