// @ts-check
"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

const STORAGE_KEY = "user_city";
const EVENT_NAME = "mehamakor:city-changed";

// MEH-1485: shared with auth-context.js (the profile↔localStorage bridge)
// so the storage key + event name have ONE owner — no duplicated magic
// strings across the two files.
export const USER_CITY_CHANGED_EVENT = EVENT_NAME;

function read() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one reader for this key; its callers are listed in __tests__/SavedCityConsumersGuard.test.js
    return localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/** Current localStorage user_city (or null). Non-hook reader for callers
 *  outside a component (e.g. the auth-context write-back listener). */
export function readUserCity() {
  return read();
}

/**
 * MEH-1485 — one-shot seed of localStorage user_city from the DB profile
 * city on auth load. Writes ONLY when localStorage is empty: a recent
 * explicit choice (localStorage) wins over a stale profile. Dispatches the
 * city-changed event so live consumers (home hero, FridayDeliveryStrip,
 * /map) refilter without a manual pick. No-op for guests / no profile city.
 */
export function seedCityFromProfile(profileCity) {
  if (!profileCity) return;
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one reader for this key; its callers are listed in __tests__/SavedCityConsumersGuard.test.js
    if (localStorage.getItem(STORAGE_KEY)) return; // localStorage wins
    localStorage.setItem(STORAGE_KEY, profileCity);
  } catch {
    return;
  }
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

/** @param {() => void} onChange */
function subscribeCity(onChange) {
  // MEH-1269: named handlers, so the cleanup removes what it added.
  /** @param {StorageEvent} e */
  const onStorage = (e) => {
    if (e.key === STORAGE_KEY) onChange();
  };
  window.addEventListener(EVENT_NAME, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

export function useUserCity() {
  // MEH-4467: a store (null on the server and while hydrating), not state
  // copied in by an effect. `override` keeps a choice made here when storage
  // is blocked (private mode), as the state version did.
  const stored = useSyncExternalStore(subscribeCity, read, () => null);
  const [override, setCityState] = useState(/** @type {{ city: string | null } | null} */ (null));
  const city = override ? override.city : stored;

  const setCity = useCallback((newCity) => {
    try {
      if (newCity) {
        localStorage.setItem(STORAGE_KEY, newCity);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {}
    // Storage took it → follow storage; blocked → hold the choice locally.
    setCityState(read() === (newCity || null) ? null : { city: newCity || null });
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  }, []);

  const clearCity = useCallback(() => setCity(null), [setCity]);

  return { city, setCity, clearCity };
}
