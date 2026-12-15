// @ts-check
/**
 * Module:   locate-city
 * Purpose:  The device's location → the name of the city it is in, for a
 *           «קרוב אליי» / «המיקום שלי» button. One flow for every caller.
 * Touches:  navigator.geolocation; localStorage via setUserLocation (the fix
 *           unlocks distance sorting on /map and the home grid); OpenStreetMap
 *           Nominatim reverse geocoding, which gets the ROUNDED point only
 *           (MEH-3219 B17).
 * Does NOT: match the city against anything, or show any message — the caller
 *           maps `error` to its own copy.
 * Related:  components/LocationModal.jsx (home city picker),
 *           components/DeliveryChecker.jsx («יש משלוח אליי?»),
 *           lib/user-location.js:125 (roundCoord), :131 (setUserLocation).
 * History:  MEH-4017 (moved out of LocationModal.jsx so the delivery checker
 *           shares it — rule of two, MEH-3612).
 */
import { useSyncExternalStore } from "react";
import { roundCoord, setUserLocation } from "@/lib/user-location";

const NOMINATIM_REVERSE = "https://nominatim.openstreetmap.org/reverse";

/** @returns {boolean} whether this browser can be asked for a location at all */
export function canLocate() {
  return typeof navigator !== "undefined" && !!navigator.geolocation;
}

// Whether the browser offers geolocation never changes while the page is open.
const geolocationNeverChanges = () => () => {};
const notOnServer = () => false;

/**
 * canLocate() as a hook that is false during server render and hydration, so a
 * «המיקום שלי» button appears only on the client without a mismatch.
 * @returns {boolean}
 */
export function useCanLocate() {
  return useSyncExternalStore(geolocationNeverChanges, canLocate, notOnServer);
}

/**
 * @param {{ city?: string, town?: string, village?: string, hamlet?: string } | undefined} address
 * @returns {string}
 */
function cityOf(address) {
  return address?.city || address?.town || address?.village || address?.hamlet || "";
}

/** GeolocationPositionError.code → our own name (W3C: 1, 2, 3). */
const FIX_ERRORS = /** @type {const} */ ({ 1: "denied", 2: "unavailable", 3: "timeout" });

/**
 * @typedef {{ lat: number, lng: number }} DeviceFix
 * @typedef {{ error: "unsupported" | "denied" | "unavailable" | "timeout" | "invalid" | "unknown" }} DeviceFixError
 */

/**
 * The one place that asks the device for its location (MEH-4467: five
 * screens each called navigator.geolocation with their own checks and
 * storage). Keeps the fix (rounded, setUserLocation) so distance sorting and
 * card distances light up, and resolves the raw point for the caller to fly
 * to or filter by. Never rejects; the caller maps `error` to its own copy and
 * NEVER shows GeolocationPositionError.message (English, developer-facing).
 *
 * Like the browser API it wraps, it may never settle when a permission prompt
 * is dismissed; a caller with a busy state releases it on its own timer.
 *
 * @param {PositionOptions} [options] passed to getCurrentPosition as given
 * @param {{ shouldKeep?: () => boolean }} [opts] `shouldKeep` false at answer
 *   time (the screen unmounted) → the fix is not stored
 * @returns {Promise<DeviceFix | DeviceFixError>}
 */
export function getDeviceFix(options, { shouldKeep } = {}) {
  if (!canLocate()) return Promise.resolve({ error: "unsupported" });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude: lat, longitude: lng } = pos?.coords || {};
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          resolve({ error: "invalid" });
          return;
        }
        if (!shouldKeep || shouldKeep()) setUserLocation(lat, lng);
        resolve({ lat, lng });
      },
      (err) => resolve({ error: FIX_ERRORS[/** @type {1|2|3} */ (err?.code)] ?? "unknown" }),
      options,
    );
  });
}

/**
 * Ask for the location, keep the fix, and resolve the city name.
 * Never rejects.
 *
 * @returns {Promise<{ city: string } | { error: "denied" | "failure" | "unsupported" }>}
 */
export async function locateCity() {
  const fix = await getDeviceFix();
  if ("error" in fix) {
    if (fix.error === "unsupported" || fix.error === "denied") return { error: fix.error };
    return { error: "failure" };
  }
  // The fix is kept BEFORE the reverse geocode, so distance sorting never
  // depends on Nominatim answering (MEH-1192 R1).
  const lat = roundCoord(fix.lat);
  const lng = roundCoord(fix.lng);
  try {
    const res = await fetch(
      `${NOMINATIM_REVERSE}?lat=${lat}&lon=${lng}&format=json&accept-language=he`,
    );
    const data = await res.json();
    const city = cityOf(data?.address);
    // No city → never hand back a placeholder that matches nothing.
    return city ? { city } : { error: "failure" };
  } catch {
    return { error: "failure" };
  }
}
