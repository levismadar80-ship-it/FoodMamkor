// @ts-check
"use client";
/**
 * Module:   use-bar-mark
 * Purpose:  Which place the phone's bottom bar marks, and where its fill stands.
 *           `useTappedPlace`: the tapped place is the marked one until its page
 *           opens, so the bar answers the finger and not the network.
 *           `useFill`: the one fill glides between tabs, and fades out and in
 *           around a place that is not a tab (the cart, an info page).
 *           `useFingerMark`: the fill comes to the finger as it lands, follows
 *           it, and stays at the tab it is lifted from, which opens. Moved off
 *           the bar, it lets go: the mark returns and nothing opens.
 * Does NOT: say which page is open (`aria-current` reads the address), or draw.
 * Related:  components/BottomNav.jsx (only caller), components/BottomNavCart.jsx,
 *           lib/bar-finger.js (the finger's code, fetched after the page).
 * History:  Sapir 29/12/2026: the fill left the old tab, came back to it, and
 *           jumped when the page opened. Framework7 9.4 and Konsta UI 5.6 (MIT)
 *           move theirs at the tap; the idea is theirs, the code is not.
 *           The same evening Sapir asked for the finger's part as well.
 */
import { useCallback, useEffect, useState } from "react";
import { optionalChunk } from "@/lib/optional-chunk";

/**
 * @param {string | null} pathname
 * @returns {[string | null, (place: string, here: boolean) => void]} the place
 *   on its way, and what a link calls in `onNavigate`; `here`: it is already open
 */
export function useTappedPlace(pathname) {
  const [going, setGoing] = useState(/** @type {{ to: string, from: string | null } | null} */ (null));
  // The address changed: the page opened, or another one did.
  if (going && going.from !== pathname) setGoing(null);
  // Back before the page opened, to an entry with the same address.
  useEffect(() => {
    if (!going) return;
    const stay = () => setGoing(null);
    window.addEventListener("popstate", stay);
    return () => window.removeEventListener("popstate", stay);
  }, [going]);
  return [going?.to ?? null, (place, here) => setGoing(here ? null : { to: place, from: pathname })];
}

/**
 * @param {number} index the marked tab, -1 for none
 * @returns {{ index: number, shown: boolean, run: number }} `index` stays at the
 *   last tab while nothing is marked, so the fill fades out in its place; `run`
 *   is its key: after that it is a new element that fades in at its own tab,
 *   and does not glide over from a place nobody saw.
 */
export function useFill(index) {
  const shown = index >= 0;
  const [fill, setFill] = useState({ index, shown, run: 0 });
  if (shown === fill.shown && (!shown || index === fill.index)) return fill;
  const next = shown ? { index, shown, run: fill.shown ? fill.run : fill.run + 1 } : { ...fill, shown };
  setFill(next);
  return next;
}

/**
 * The finger's part of the bar. A mouse and a keyboard use the links as they are.
 * The fill's place under the finger is a CSS variable on the bar (`--finger`), so
 * following it does not render the bar again, and lifting it leaves React's own place.
 * @returns {{ held: number | null, bar: (el: HTMLElement | null) => (() => void) | undefined }}
 *   `held`: the tab under the finger; `bar`: the ref of the bar.
 */
export function useFingerMark() {
  const [held, setHeld] = useState(/** @type {number | null} */ (null));
  const bar = useCallback((/** @type {HTMLElement | null} */ el) => {
    if (!el) return undefined;
    let gone = false;
    /** @type {(() => void) | undefined} */
    let stop;
    // After the page's own code: until it is here, a tap is the browser's own.
    const fetchIt = async () => {
      const chunk = await optionalChunk(() => import("@/lib/bar-finger"), "bar-finger")();
      if (!gone && "followFinger" in chunk) stop = chunk.followFinger(el, setHeld);
    };
    if (document.readyState === "complete") void fetchIt();
    else window.addEventListener("load", fetchIt, { once: true });
    return () => {
      gone = true;
      window.removeEventListener("load", fetchIt);
      stop?.();
    };
  }, []);
  return { held, bar };
}
