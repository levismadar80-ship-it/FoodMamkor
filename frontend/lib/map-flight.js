// @ts-check
/**
 * Module:   map-flight
 * Purpose:  Move the Leaflet camera safely while a panel is hidden.
 * Does NOT: choose the destination or the zoom.
 * Related:  MapComponent.jsx, MapClient.jsx, reduced-motion.js
 * History:  MEH-4821 (phone map trial)
 */
import { prefersReducedMotion } from "@/lib/reduced-motion";

/**
 * Leaflet's animated flyTo divides by the viewport size. A hidden map can
 * report 0×0 even with valid coordinates. Use its non-animated setView path
 * in that case so the chosen destination is still there on return.
 * @param {any} map
 * @param {any} center
 * @param {number} zoom
 */
export function moveMapTo(map, center, zoom) {
  if (!map) return;
  const size = map.getSize?.();
  const animate = size?.x > 0 && size?.y > 0 && !prefersReducedMotion();
  map.flyTo(center, zoom, { duration: 1.2, animate });
}
