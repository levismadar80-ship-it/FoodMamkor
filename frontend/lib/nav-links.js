// @ts-check
/**
 * Module:   nav-links
 * Purpose:  The one place that builds "navigate there" links (Waze + Google
 *           Maps) — from a map point, or from a text address when there is no
 *           point. Every surface that offers navigation calls these.
 * Does NOT: render the buttons (components/NavAppGlyphs.jsx AddressNavLinks,
 *           MiniMap, DeliveryBlock PickupRow do) or decide when to show them.
 * History:  MEH-2592 C (Google beside Waze) · MEH-2548 (address links for
 *           events) · MEH-2994 (three copies → this module; URLs unchanged) ·
 *           MEH-4784 (one link through several stops).
 */

/** Links to a lat/lng point, or null when either coordinate is missing/NaN. */
export function coordsNavLinks(lat, lng) {
  if (lat == null || lng == null || isNaN(Number(lat)) || isNaN(Number(lng))) return null;
  return {
    waze: `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`,
    google: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`,
  };
}

/**
 * One Google Maps driving link through several points, in order: the last is
 * the destination, the rest are waypoints, and the start is left to Google
 * (where the visitor is). Google only: a Waze link takes one destination.
 * @param {{ lat: number, lng: number }[]} points
 * @returns {string | null}
 */
export function routeNavLink(points) {
  if (!points.length) return null;
  const at = points.map((p) => `${p.lat},${p.lng}`);
  const params = new URLSearchParams({ api: "1", destination: at[at.length - 1], travelmode: "driving" });
  if (at.length > 1) params.set("waypoints", at.slice(0, -1).join("|"));
  return `https://www.google.com/maps/dir/?${params}`;
}

/** Waze / Google Maps links built from a text address, for an event or
 *  experience with no map point. Empty parts are dropped; none left → null. */
export function addressNavLinks(...parts) {
  const q = parts.map((p) => (p || "").trim()).filter(Boolean).join(", ");
  if (!q) return null;
  const e = encodeURIComponent(q);
  return {
    waze: `https://waze.com/ul?q=${e}&navigate=yes`,
    google: `https://www.google.com/maps/search/?api=1&query=${e}`,
  };
}
