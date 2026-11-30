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
const PERMISSION_DENIED = 1;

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

/**
 * Ask for the location, keep the fix, and resolve the city name.
 * Never rejects.
 *
 * @returns {Promise<{ city: string } | { error: "denied" | "failure" | "unsupported" }>}
 */
export function locateCity() {
  if (!canLocate()) return Promise.resolve({ error: "unsupported" });
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        // Kept BEFORE the reverse geocode, so distance sorting never depends
        // on Nominatim answering (MEH-1192 R1).
        setUserLocation(pos.coords.latitude, pos.coords.longitude);
        const lat = roundCoord(pos.coords.latitude);
        const lng = roundCoord(pos.coords.longitude);
        try {
          const res = await fetch(
            `${NOMINATIM_REVERSE}?lat=${lat}&lon=${lng}&format=json&accept-language=he`,
          );
          const data = await res.json();
          const city = cityOf(data?.address);
          // No city → never hand back a placeholder that matches nothing.
          resolve(city ? { city } : { error: "failure" });
        } catch {
          resolve({ error: "failure" });
        }
      },
      (err) => resolve({ error: err?.code === PERMISSION_DENIED ? "denied" : "failure" }),
    );
  });
}
