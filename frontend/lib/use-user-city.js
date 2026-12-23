// @ts-check
"use client";

import { useCallback, useSyncExternalStore } from "react";

const STORAGE_KEY = "user_city";
const EVENT_NAME = "mehamakor:city-changed";

// MEH-1485: shared with auth-context.js (the profile↔localStorage bridge)
// so the storage key + event name have ONE owner — no duplicated magic
// strings across the two files.
export const USER_CITY_CHANGED_EVENT = EVENT_NAME;

function read() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- the one reader for this key; structural/saved-city-render holds its callers
    return localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

/** A city picked while storage is blocked (private mode), for this page load.
 *  @type {{ city: string | null } | null} */
let held = null;

/** The saved city right now (or null). Call it where something HAPPENS: a tap
 *  handler, an event listener. Never while rendering: the server drew the page
 *  without it, so whatever it paints moves after the load (MEH-3857).
 *  structural/saved-city-render reports a call made while rendering. */
export function readUserCity() {
  return held ? held.city : read();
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
    // eslint-disable-next-line no-restricted-syntax -- the one reader for this key; structural/saved-city-render holds its callers
    if (localStorage.getItem(STORAGE_KEY)) return; // localStorage wins
    localStorage.setItem(STORAGE_KEY, profileCity);
  } catch {
    return;
  }
  followFlag();
  window.dispatchEvent(new CustomEvent(EVENT_NAME));
}

/** The inline script's flag (lib/prehydration-flags-inline.js) paints the saved
 *  city until a page is ready. After another pick, the next page of the same
 *  visit must not start on the old one (MEH-3080). */
function followFlag() {
  const root = document.documentElement;
  const city = readUserCity();
  if (!city || city.length > 60) { root.removeAttribute("data-saved-city"); return; }
  root.style.setProperty("--saved-city", JSON.stringify(city));
  root.setAttribute("data-saved-city", "");
}

/** @param {() => void} onChange */
function subscribeCity(onChange) {
  // MEH-1269: named handlers, so the cleanup removes what it added.
  /** @param {StorageEvent} e */
  const onStorage = (e) => {
    if (e.key !== STORAGE_KEY) return;
    held = null; // another tab could write, so storage is the truth again
    onChange();
  };
  window.addEventListener(EVENT_NAME, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** Save or clear the city. Returns no city on purpose (MEH-3531): a component
 *  reads it with readUserCity() when she taps, so painting it after the load
 *  is not the default. */
export function useUserCity() {
  const setCity = useCallback((newCity) => {
    try {
      if (newCity) {
        localStorage.setItem(STORAGE_KEY, newCity);
      } else {
        localStorage.removeItem(STORAGE_KEY);
      }
    } catch {}
    // Storage took it → follow storage; blocked → hold the choice in memory.
    held = read() === (newCity || null) ? null : { city: newCity || null };
    followFlag();
    window.dispatchEvent(new CustomEvent(EVENT_NAME));
  }, []);

  const clearCity = useCallback(() => setCity(null), [setCity]);

  return { setCity, clearCity };
}

/** The saved city as a render value: null on the server and while hydrating,
 *  then the city. Everything it paints appears after the load, so each import
 *  needs an eslint-disable for structural/saved-city-render that says why
 *  nothing moves. */
export function useUserCityInRender() {
  return useSyncExternalStore(subscribeCity, readUserCity, () => null);
}
