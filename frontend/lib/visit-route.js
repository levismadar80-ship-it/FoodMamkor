// @ts-check
"use client";

/**
 * Module:   visit-route
 * Purpose:  The visitor's route for a day of visits (MEH-4784): up to
 *           MAX_ROUTE_STOPS businesses picked on /map, in the order she set.
 * Touches:  localStorage `mehamakor:visit-route:v1` (Sapir 23/12). The privacy
 *           page says so (privacy.sections.cookies.storage_11). A route not
 *           written for ROUTE_TTL_MS (a change, or the refresh of a visit to
 *           the map) is dropped on the next read.
 * Does NOT: build the link (lib/nav-links.js routeNavLink), draw anything
 *           (map/components/VisitRoute.jsx), or read the server
 *           (map/state/useRouteRefresh.js).
 * Why a snapshot (name, coordinates) and not an id: every filter replaces the
 *           list the map holds, so an id could stop resolving mid-plan.
 * Why `live` is never stored: hours kept for a week would be shown as today's.
 *           A route read from storage has none until the refresh brings them.
 * History:  MEH-4784 (creation, then the saved copy and the hours).
 */
import { useSyncExternalStore } from "react";

/**
 * Google Maps links take 3 waypoints on a phone browser, plus the destination
 * (developers.google.com/maps/documentation/urls/get-started, waypoints).
 */
export const MAX_ROUTE_STOPS = 4;

export const ROUTE_STORAGE_KEY = "mehamakor:visit-route:v1";
export const ROUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

/**
 * `main`: the business's main place, not another branch, a pickup point or a
 * market stand.
 * `live`: the business as the server gave it in this page load, for its hours.
 * @typedef {{ key: string, producerId: string, main: boolean, name: string, place: string, lat: number, lng: number, path: string | null, live?: { producer: any, location: any } }} RouteStop
 */

/** @type {RouteStop[]} */
const EMPTY = [];
/** @type {RouteStop[]} */
let stops = EMPTY;
/** The stored text `stops` was last read from or written as. @type {string | null} */
let storedText = null;
/** @type {Set<() => void>} */
const listeners = new Set();

/** @param {any} s @returns {s is RouteStop} */
function isStop(s) {
  return Boolean(s)
    && ["key", "producerId", "name", "place"].every((field) => typeof s[field] === "string")
    && Number.isFinite(s.lat) && Number.isFinite(s.lng)
    && (s.path === null || (typeof s.path === "string" && /^\/(?!\/)/.test(s.path)));
}

/** @param {string | null} text @returns {RouteStop[]} */
function parseSavedRoute(text) {
  if (!text) return EMPTY;
  try {
    const saved = JSON.parse(text);
    if (!Array.isArray(saved?.stops) || !(Date.now() - saved.savedAt < ROUTE_TTL_MS)) return EMPTY;
    return saved.stops.filter(isStop).slice(0, MAX_ROUTE_STOPS);
  } catch {
    return EMPTY;
  }
}

/** @param {RouteStop[]} next */
function save(next) {
  try {
    if (next.length === 0) {
      window.localStorage.removeItem(ROUTE_STORAGE_KEY);
      storedText = null;
      return;
    }
    const kept = next.map(({ live, ...stop }) => stop);
    const text = JSON.stringify({ savedAt: Date.now(), stops: kept });
    window.localStorage.setItem(ROUTE_STORAGE_KEY, text);
    storedText = text;
  } catch {
    // Private mode or a full store: the route lives in memory until a reload.
  }
}

/** @param {RouteStop[]} next */
function set(next) {
  stops = next;
  save(next);
  for (const listener of listeners) listener();
}

/** @param {() => void} listener */
function subscribeRoute(listener) {
  listeners.add(listener);
  // Another tab changed the route.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * The route as it stands in storage. The same array comes back until the
 * stored text changes, so it is a stable snapshot; when storage does not work
 * the text never changes and the list in memory stands.
 * @returns {RouteStop[]}
 */
export function getRouteStops() {
  if (typeof window === "undefined") return EMPTY;
  try {
    // eslint-disable-next-line no-restricted-syntax -- draws only the pill that floats over the map, so nothing moves when it arrives
    const text = window.localStorage.getItem(ROUTE_STORAGE_KEY);
    if (text !== storedText) {
      storedText = text;
      // Another tab's change keeps what this one already knows.
      const known = new Map(stops.map((s) => [s.key, s.live]));
      stops = parseSavedRoute(text).map((s) => (known.get(s.key) ? { ...s, live: known.get(s.key) } : s));
      // Too old or unreadable: not left on the device either.
      if (text && stops.length === 0) {
        window.localStorage.removeItem(ROUTE_STORAGE_KEY);
        storedText = null;
      }
    }
  } catch {
    // Same as save().
  }
  return stops;
}

/**
 * Adds a stop at the end. False when the route is full; a stop already in it
 * is left where it is.
 * @param {RouteStop} stop
 */
export function addRouteStop(stop) {
  const now = getRouteStops();
  if (now.some((s) => s.key === stop.key)) return true;
  if (now.length >= MAX_ROUTE_STOPS) return false;
  set([...now, stop]);
  return true;
}

/** @param {string} key */
export function removeRouteStop(key) {
  set(getRouteStops().filter((s) => s.key !== key));
}

/**
 * «ביטול» on a removal: each stop back in the place it had.
 * @param {RouteStop[]} before the route as it was @param {string[]} keys what was taken out
 * @returns {boolean} false when the route filled up meanwhile and nothing was put back
 */
export function putRouteStopsBack(before, keys) {
  const next = [...getRouteStops()];
  before.forEach((stop, place) => {
    if (keys.includes(stop.key) && !next.some((s) => s.key === stop.key)) next.splice(place, 0, stop);
  });
  if (next.length > MAX_ROUTE_STOPS) return false;
  set(next);
  return true;
}

/**
 * Puts a fresh copy of a stop in its place. Its key changes when the business
 * moved. Nothing happens when the stop left the route in the meantime.
 * @param {string} key @param {RouteStop} fresh
 */
export function updateRouteStop(key, fresh) {
  const now = getRouteStops();
  if (!now.some((s) => s.key === key)) return;
  set(now.filter((s) => s.key === key || s.key !== fresh.key).map((s) => (s.key === key ? fresh : s)));
}

/** Moves a stop one place earlier. @param {string} key */
export function moveRouteStopUp(key) {
  const next = [...getRouteStops()];
  const i = next.findIndex((s) => s.key === key);
  if (i < 1) return;
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  set(next);
}

export function clearRoute() {
  set(EMPTY);
}

/** The route, live. Empty on the server and while hydrating. */
export function useRouteStops() {
  return useSyncExternalStore(subscribeRoute, getRouteStops, () => EMPTY);
}
