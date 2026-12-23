// @ts-check
"use client";
/**
 * Module:   chosen-way
 * Purpose:  Delivery or pickup, as she chose it in this visit: on a list
 *           («משלוח» / «איסוף» on home, /producers, /map) or in an order. The
 *           next order sheet opens on it instead of on the business's first
 *           way (MEH-3080, Sapir 23/12).
 * Does NOT: store anything. It lives in memory until the page is reloaded, as
 *           the sheet's own drafts do, so /privacy's list of what the browser
 *           keeps stays true.
 * Related:  components/public/OrderSheet.jsx · lib/filter-url.js
 *           (discoveryFulfillmentMode)
 */
import { useEffect, useRef } from "react";

/** @type {"delivery" | "pickup" | null} */
let chosen = null;

/** @param {string} mode @returns {mode is "delivery" | "pickup"} */
const isWay = (mode) => mode === "delivery" || mode === "pickup";

/** Her pick in an order sheet. A parcel is one business's way, not a preference. @param {string} way */
export function noteChosenWay(way) {
  if (isWay(way)) chosen = way;
}

export function forgetChosenWay() {
  chosen = null;
}

/** The way an order sheet opens on: hers when the business offers it, else its first.
 *  @template {string} T @param {readonly T[]} ways @returns {T | undefined} */
export function openingWay(ways) {
  return ways.find((way) => way === chosen) ?? ways[0];
}

/**
 * Follows a list's delivery / pickup filter. Taking the choice back on the same
 * list forgets it; opening another list with nothing chosen does not. Only a
 * change on the list counts: a list shown again on Back runs its effects again
 * (MEH-3987), and must not undo what she picked in an order since.
 * @param {string} mode discoveryFulfillmentMode(chips)
 */
export function useNoteChosenWay(mode) {
  const before = useRef("");
  useEffect(() => {
    if (mode === before.current) return;
    if (isWay(mode)) noteChosenWay(mode);
    else if (chosen === before.current) forgetChosenWay();
    before.current = mode;
  }, [mode]);
}
