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
 * Related:  components/BottomNav.jsx (only caller), components/BottomNavCart.jsx.
 * History:  Sapir 29/12/2026: the fill left the old tab, came back to it, and
 *           jumped when the page opened. Framework7 9.4 and Konsta UI 5.6 (MIT)
 *           move theirs at the tap; the idea is theirs, the code is not.
 *           The same evening Sapir asked for the finger's part as well. Theirs
 *           counts from the left, so in Hebrew the mark runs out of the bar
 *           (measured in Framework7 9.4); here the place counts from the start
 *           edge, as Ionic's segment does (MIT, `isRTL`).
 */
import { useCallback, useEffect, useState } from "react";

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
 * Where a finger is on the bar, counted from its start edge (right in Hebrew).
 * @param {{ x: number, left: number, right: number, count: number, rtl: boolean }} at
 * @returns {{ slot: number, offset: number }} the nearest tab, and how far from
 *   the start edge the fill stands with its middle under the finger
 */
export function fingerPlace({ x, left, right, count, rtl }) {
  const width = (right - left) / count;
  const fromStart = (rtl ? right - x : x - left) - width / 2;
  const offset = Math.max(0, Math.min(fromStart, right - left - width));
  return { slot: Math.round(offset / width), offset };
}

/** A thumb is not exact: this far above or below the bar it is still on it. */
const REACH_PX = 24;

/**
 * The finger's part of the bar. A mouse and a keyboard use the links as they are.
 * The fill's place under the finger is a CSS variable on the bar (`--finger`), so
 * following it does not render the bar again, and lifting it leaves React's own place.
 * @returns {{ held: number | null, bar: (el: HTMLElement | null) => (() => void) | undefined }}
 *   `held`: the tab under the finger; `bar`: the ref of the bar. The fill's track
 *   in it has `data-bar-track`, and each tab is one link or button.
 */
export function useFingerMark() {
  const [held, setHeld] = useState(/** @type {number | null} */ (null));
  const bar = useCallback((/** @type {HTMLElement | null} */ el) => {
    if (!el) return undefined;
    /** @type {{ id: number, slot: number | null, moved: boolean, tabs: HTMLElement[], left: number, right: number, top: number, bottom: number, rtl: boolean } | null} */
    let finger = null;
    const letGo = () => {
      el.style.removeProperty("--finger");
      setHeld(null);
    };
    const follow = (/** @type {PointerEvent} */ event) => {
      if (!finger) return;
      if (event.clientY < finger.top - REACH_PX || event.clientY > finger.bottom + REACH_PX) {
        finger.slot = null;
        letGo();
        return;
      }
      const { slot, offset } = fingerPlace({ ...finger, x: event.clientX, count: finger.tabs.length });
      if (finger.slot !== null && finger.slot !== slot) finger.moved = true;
      finger.slot = slot;
      el.style.setProperty("--finger", `${offset}px`);
      setHeld(slot);
    };
    const leave = () => {
      finger = null;
      letGo();
    };
    const down = (/** @type {PointerEvent} */ event) => {
      const track = el.querySelector("[data-bar-track]");
      if (event.pointerType !== "touch" || finger || !track) return;
      const { left, right, top, bottom } = track.getBoundingClientRect();
      const tabs = /** @type {HTMLElement[]} */ ([...track.querySelectorAll("a, button")]);
      finger = { id: event.pointerId, slot: null, moved: false, tabs, left, right, top, bottom, rtl: getComputedStyle(track).direction === "rtl" };
      follow(event);
    };
    const move = (/** @type {PointerEvent} */ event) => {
      if (event.pointerId === finger?.id) follow(event);
    };
    const up = (/** @type {PointerEvent} */ event) => {
      if (!finger || event.pointerId !== finger.id) return;
      const tab = finger.slot === null ? null : finger.tabs[finger.slot];
      // Dragged back to the open page: a change of mind. A tap on it is a tap.
      const back = finger.moved && tab?.getAttribute("aria-current") === "page";
      // The tab first: its place is already the marked one when the fill is let go.
      if (!back) tab?.click();
      leave();
    };
    const cancel = (/** @type {PointerEvent} */ event) => {
      if (event.pointerId === finger?.id) leave();
    };
    // The browser's own click would open the tab the finger landed on, not the
    // one it was lifted from. `up` clicks instead.
    const noClick = (/** @type {TouchEvent} */ event) => {
      if (finger) event.preventDefault();
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("touchstart", noClick, { passive: false });
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", cancel);
    return () => {
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("touchstart", noClick);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", cancel);
      // The page under the finger closed the bar.
      if (finger) leave();
    };
  }, []);
  return { held, bar };
}
