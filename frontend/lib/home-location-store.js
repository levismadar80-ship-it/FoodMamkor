// @ts-check
/**
 * Module:   home-location-store
 * Purpose:  Hands the home page's location (where the list is, and the two
 *           choices) to the header, so «איפה אתם?» goes up with the search
 *           once it scrolls into the header (Sapir 13/12, option א).
 * Touches:  nothing outside memory.
 * Does NOT: keep the location (use-home-page and the saved city do) or know
 *           any page but home: HomeClient publishes while it is shown and
 *           clears on cleanup, and the Header draws it only on "/".
 * Related:  lib/home-location-publisher.js (the page's side: it is not in the
 *           header, so /map's first load does not carry it), components/Header.jsx,
 *           app/[locale]/home/HomeLocationChip.jsx (what both draw).
 */
import { useSyncExternalStore } from "react";

/**
 * @typedef {{
 *   geoLoading?: boolean,
 *   geoActive?: boolean,
 *   cityActive?: string | null | false,
 *   userCity?: string | null,
 *   onNearMe: (opts?: { inPlace?: boolean }) => Promise<"ok" | "denied" | "failed"> | void,
 *   onCity: () => void,
 *   onPickCity: () => void,
 *   onSelectCity: (city: string) => void,
 * }} HomeLocation
 */

/**
 * Which home.location string says where the list is: «בחיפוש…», «קרוב אליי»,
 * «משלוח ל…», or the question «איפה אתם?». One owner for the chip and the
 * phone header's second line.
 * @param {{ geoLoading?: boolean, geoActive?: boolean, cityActive?: string | null | false }} p
 * @returns {{ key: "searching" | "near_me" | "city_set" | "label", values?: Record<string, string> }}
 */
export function homeLocationLabel({ geoLoading, geoActive, cityActive }) {
  if (geoLoading) return { key: "searching" };
  if (geoActive) return { key: "near_me" };
  if (cityActive) return { key: "city_set", values: { city: String(cityActive) } };
  return { key: "label" };
}

/** @type {HomeLocation | null} */
let current = null;
/** @type {Set<() => void>} */
const listeners = new Set();

/** @param {HomeLocation | null} next */
export function publishHomeLocation(next) {
  current = next;
  for (const l of listeners) l();
}

/** @param {() => void} l */
function subscribeHomeLocation(l) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** The location the home page published, or null (and null on the server). */
export function useHomeLocation() {
  return useSyncExternalStore(subscribeHomeLocation, () => current, () => null);
}
