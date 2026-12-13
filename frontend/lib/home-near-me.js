// @ts-check
/**
 * Module:   home-near-me
 * Purpose:  Remembers that the visitor chose «קרוב אליי» on the home page, so
 *           the next visit opens on the businesses near her (Sapir 13/12, like
 *           Wolt and Airbnb, which open on the last place).
 * Touches:  localStorage key `mehamakor_home_near_me` ("1").
 * Does NOT: hold the coordinates: those stay in lib/user-location.js (one
 *           owner of the fix, MEH-2014). Without a stored fix nothing is
 *           applied, so the browser is never asked for the location on load.
 * Related:  lib/use-home-page.js (handleNearMe, handleClearLocation,
 *           handleCitySelected, the mount effect).
 * History:  MEH-3080 (Sapir 13/12).
 */
import { getUserLocation } from "@/lib/user-location";

export const NEAR_ME_KEY = "mehamakor_home_near_me";

/** @param {boolean} on */
export function rememberNearMe(on) {
  try {
    if (on) window.localStorage.setItem(NEAR_ME_KEY, "1");
    else window.localStorage.removeItem(NEAR_ME_KEY);
  } catch {
    // Private mode or no storage: the next visit simply starts unfiltered.
  }
}

/**
 * The stored fix when the visitor left the page filtered «קרוב אליי», else null.
 * @returns {{ lat: number, lng: number } | null}
 */
export function rememberedNearMe() {
  try {
    if (window.localStorage.getItem(NEAR_ME_KEY) !== "1") return null;
  } catch {
    return null;
  }
  return getUserLocation();
}
