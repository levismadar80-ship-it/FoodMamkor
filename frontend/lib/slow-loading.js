// @ts-check
"use client";

/**
 * Module:   slow-loading
 * Purpose:  Know when something on the screen has been loading for longer than
 *           a normal wait, so the site can say «עדיין טוען» instead of leaving
 *           a grey shape or a silent button (Sapir 27/12/2026).
 *           Every shared loader calls useSlowLoading() and puts the ref on its
 *           own element, or draws components/ui/SlowLoadingWatch.jsx inside it
 *           (`<SkeletonBlock watch>`); components/SlowLoadingNotice.jsx says
 *           the sentence.
 * Why 6 s:  design systems that set a number change the message between 5 and
 *           15 seconds (Cengage React Magma: 1-5 s «Loading», 5-15 s «still
 *           loading», later «there may be a problem»), and Nielsen puts the
 *           limit of attention at 10 s. Our third step is the error at 15 s.
 * Does NOT: stop or retry anything. A request that gives up is an error, and
 *           its screen says so (lib/api.js: 15 s for most requests).
 *           Speak for a button that already says what it does
 *           (`loadingText`), or for a strip the page can do without.
 * Related:  components/Skeleton.jsx, components/BrandLoader.jsx,
 *           components/NavigationProgress.jsx, lib/toast.js.
 * History:  MEH-4316 (creation, 27/12/2026).
 */

import { useEffect, useRef } from "react";

/** How long a loader is in view, without a break, before the notice. */
export const SLOW_AFTER_MS = 6000;
const TICK_MS = 1000;

/** @typedef {"page" | "action"} SlowKind what waits: a screen, or a button that was pressed */

/** @type {Map<object, SlowKind>} the loaders that passed SLOW_AFTER_MS in view */
const slow = new Map();
/** @type {Set<() => void>} */
const listeners = new Set();
const tell = () => listeners.forEach((listener) => listener());

/** @param {() => void} listener */
export function subscribeSlowLoading(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What the notice is about; a pressed button comes first. @returns {SlowKind | null} */
export function slowLoadingKind() {
  if (slow.size === 0) return null;
  return [...slow.values()].includes("action") ? "action" : "page";
}

/** A list that waits below the fold for a scroll is not a slow page. @param {Element | null} element */
function isInView(element) {
  if (!element) return false;
  const { top, bottom, height } = element.getBoundingClientRect();
  return height > 0 && bottom > 0 && top < window.innerHeight;
}

/**
 * @param {boolean} [active] false while the loader is mounted and not loading
 * @param {SlowKind} [kind]
 * @returns {import("react").RefObject<any>} goes on the loader's own element
 */
export function useSlowLoading(active = true, kind = "page") {
  const ref = useRef(/** @type {any} */ (null));
  useEffect(() => {
    if (!active) return undefined;
    const token = {};
    let seenMs = 0;
    const timer = setInterval(() => {
      seenMs = isInView(ref.current) ? seenMs + TICK_MS : 0;
      if (seenMs < SLOW_AFTER_MS) return;
      clearInterval(timer);
      slow.set(token, kind);
      tell();
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      if (slow.delete(token)) tell();
    };
  }, [active, kind]);
  return ref;
}
