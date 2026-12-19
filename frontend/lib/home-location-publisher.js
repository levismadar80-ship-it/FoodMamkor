// @ts-check
/**
 * Module:   home-location-publisher
 * Purpose:  The home page's side of lib/home-location-store: one stable
 *           location object, published while the page is shown.
 * Does NOT: live in the store file, which the Header imports on every page:
 *           this hook is home-only, and in the store it cost /map's first
 *           load bytes (MEH-4277 budget).
 * Related:  lib/home-location-store.js, app/[locale]/home/HomeClient.jsx.
 */
import { useEffect, useMemo, useRef } from "react";
import { publishHomeLocation } from "@/lib/home-location-store";

/** @typedef {import("@/lib/home-location-store").HomeLocation} HomeLocation */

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
