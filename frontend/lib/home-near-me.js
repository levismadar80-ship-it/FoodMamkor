// @ts-check
/**
 * Module:   home-near-me
 * Purpose:  Remembers that the visitor chose «קרוב אליי» on the home page, so
 *           the next visit opens on the businesses near her (Sapir 13/12, like
 *           Wolt and Airbnb, which open on the last place).
 * Touches:  localStorage key `mehamakor_home_near_me` (the time it was
 *           set, in ms). A mark older than NEAR_ME_MAX_AGE_MS is ignored, so a
 *           fix from weeks ago (or another town) never drives the list.
 * Does NOT: hold the coordinates: those stay in lib/user-location.js (one
 *           owner of the fix, MEH-2014). Without a stored fix nothing is
 *           applied, so the browser is never asked for the location on load.
 * Related:  lib/use-home-page.js (handleNearMe, handleClearLocation,
 *           handleCitySelected, the mount effect).
 * History:  MEH-3080 (Sapir 13/12).
 */
import { getUserLocation } from "@/lib/user-location";

export const NEAR_ME_KEY = "mehamakor_home_near_me";
/** Seven days: a returning visitor this week is likely in the same place. */
export const NEAR_ME_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** @param {boolean} on */
export function rememberNearMe(on) {
  try {
    if (on) window.localStorage.setItem(NEAR_ME_KEY, String(Date.now()));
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
    // eslint-disable-next-line no-restricted-syntax -- read on mount only to choose the grid's feed; the grid already shows its loading frame then, the location chip keeps its slot, and spec 50 seeds this key
    const setAt = Number(window.localStorage.getItem(NEAR_ME_KEY));
    if (!Number.isFinite(setAt) || setAt <= 0) return null;
    if (Date.now() - setAt > NEAR_ME_MAX_AGE_MS) {
      window.localStorage.removeItem(NEAR_ME_KEY);
      return null;
    }
  } catch {
    // unreadable record: «near me» is off until she turns it on again
    return null;
  }
  return getUserLocation();
}
