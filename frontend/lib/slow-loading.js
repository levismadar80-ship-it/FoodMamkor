// @ts-check
"use client";

/**
 * Module:   slow-loading
 * Purpose:  Know when something on the screen has been loading for longer than
 *           a normal wait, so the site can say «עדיין טוען» instead of leaving
 *           a grey shape with no word (Sapir 27/12/2026).
 *           Every shared loader calls useSlowLoading() and puts the ref on its
 *           own element; components/SlowLoadingNotice.jsx says the sentence.
 * Does NOT: stop or retry anything. A request that gives up is an error, and
 *           its screen says so (lib/api.js: 15 s for most requests).
 *           Cover a button that sends: ButtonSpinner is not a page that loads.
 * Related:  components/Skeleton.jsx, components/BrandLoader.jsx,
 *           components/NavigationProgress.jsx, lib/toast.js.
 * History:  MEH-4316 (creation, 27/12/2026).
 */

import { useEffect, useRef } from "react";

/** How long a loader is on before the notice. */
export const SLOW_AFTER_MS = 6000;
const RECHECK_MS = 1000;

/** @type {Set<object>} the loaders that passed SLOW_AFTER_MS in view */
const slow = new Set();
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

export const isSlowLoading = () => slow.size > 0;

/** A list that waits below the fold for a scroll is not a slow page. @param {Element | null} element */
function isInView(element) {
  if (!element) return false;
  const { top, bottom, height } = element.getBoundingClientRect();
  return height > 0 && bottom > 0 && top < window.innerHeight;
}

/**
 * @param {boolean} [active] false while the loader is mounted and not loading
 * @returns {import("react").RefObject<any>} goes on the loader's own element
 */
export function useSlowLoading(active = true) {
  const ref = useRef(/** @type {any} */ (null));
  useEffect(() => {
    if (!active) return undefined;
    const token = {};
    /** @type {ReturnType<typeof setTimeout>} */
    let timer;
    const check = () => {
      if (isInView(ref.current)) {
        slow.add(token);
        tell();
      } else {
        timer = setTimeout(check, RECHECK_MS);
      }
    };
    timer = setTimeout(check, SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      if (slow.delete(token)) tell();
    };
  }, [active]);
  return ref;
}
