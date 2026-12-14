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
 * Related:  app/[locale]/home/HomeClient.jsx (publisher), components/Header.jsx,
 *           app/[locale]/home/HomeLocationChip.jsx (what both draw).
 */
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";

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

/**
 * The home page's side: one stable location object (it changes only when
 * what the chip shows changes), published while the page is shown and
 * cleared when it is hidden or left (a kept-alive page runs its cleanup).
 * The handlers are read at tap time, so the page's newest ones always run.
 * @param {HomeLocation} next
 * @returns {HomeLocation}
 */
export function usePublishHomeLocation(next) {
  const latest = useRef(next);
  useEffect(() => {
    latest.current = next;
  });
  const { geoLoading, geoActive, cityActive, userCity } = next;
  const location = useMemo(
    () => ({
      geoLoading,
      geoActive,
      cityActive,
      userCity,
      /** @param {{ inPlace?: boolean }} [opts] */
      onNearMe: (opts) => latest.current.onNearMe(opts),
      onCity: () => latest.current.onCity(),
      onPickCity: () => latest.current.onPickCity(),
      /** @param {string} city */
      onSelectCity: (city) => latest.current.onSelectCity(city),
    }),
    [geoLoading, geoActive, cityActive, userCity],
  );
  useEffect(() => {
    publishHomeLocation(location);
    return () => publishHomeLocation(null);
  }, [location]);
  return location;
}
