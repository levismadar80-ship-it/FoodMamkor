// @ts-check
"use client";

/**
 * Module:   visit-route
 * Purpose:  The visitor's route for a day of visits (MEH-4784): up to
 *           MAX_ROUTE_STOPS businesses picked on /map, in the order she set.
 * Does NOT: write to localStorage / sessionStorage. The list lives in memory:
 *           it survives filters and a visit to a business page and back, and a
 *           reload clears it. The privacy page lists everything the site keeps
 *           in the browser, so storing it needs a line there first.
 *           Does not build the link (lib/nav-links.js routeNavLink) or draw
 *           anything (map/components/VisitRoute.jsx).
 * Why a snapshot (name, coordinates) and not an id: every filter replaces the
 *           list the map holds, so an id could stop resolving mid-plan.
 * History:  MEH-4784 (creation).
 */
import { useSyncExternalStore } from "react";

/**
 * Google Maps links take 3 waypoints on a phone browser, plus the destination
 * (developers.google.com/maps/documentation/urls/get-started, waypoints).
 */
export const MAX_ROUTE_STOPS = 4;

/**
 * @typedef {{ key: string, name: string, place: string, lat: number, lng: number, path: string | null }} RouteStop
 */

/** @type {RouteStop[]} */
const EMPTY = [];
/** @type {RouteStop[]} */
let stops = EMPTY;
/** @type {Set<() => void>} */
const listeners = new Set();

/** @param {RouteStop[]} next */
function set(next) {
  stops = next;
  for (const listener of listeners) listener();
}

/** @param {() => void} listener */
function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** @returns {RouteStop[]} */
export function getRouteStops() {
  return stops;
}

/**
 * Adds a stop at the end. False when the route is full; a stop already in it
 * is left where it is.
 * @param {RouteStop} stop
 */
export function addRouteStop(stop) {
  if (stops.some((s) => s.key === stop.key)) return true;
  if (stops.length >= MAX_ROUTE_STOPS) return false;
  set([...stops, stop]);
  return true;
}

/** @param {string} key */
export function removeRouteStop(key) {
  set(stops.filter((s) => s.key !== key));
}

/** Moves a stop one place earlier. @param {string} key */
export function moveRouteStopUp(key) {
  const i = stops.findIndex((s) => s.key === key);
  if (i < 1) return;
  const next = [...stops];
  [next[i - 1], next[i]] = [next[i], next[i - 1]];
  set(next);
}

export function clearRoute() {
  set(EMPTY);
}

/** The route, live. Empty on the server and while hydrating. */
export function useRouteStops() {
  return useSyncExternalStore(subscribe, getRouteStops, () => EMPTY);
}
