// @ts-check
"use client";
/**
 * Module:   use-placeholder-shown
 * Purpose:  Tells whether a loading placeholder became visible while `waiting`
 *           was true. Placeholders stay invisible for their first 300-400 ms
 *           (app/globals.css), so a second one that takes over needs to know:
 *           the first was seen → show at once (`loader-instant`), or it blinks;
 *           the first was not seen → wait like any other, or a fast load
 *           flashes one.
 * Touches:  reads the DOM under #main-content while waiting; writes nothing.
 * Related:  components/Skeleton.jsx, components/BrandLoader.jsx.
 * History:  MEH-3068.
 */
import { useEffect, useState } from "react";

const PLACEHOLDER = "#main-content :is(.skeleton-box, .brand-loader)";
const CHECK_MS = 50;

/** @param {Element} el */
const isSeen = (el) => Boolean(el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }));

/**
 * @param {boolean} waiting
 * @returns {boolean} true once seen, and it stays true after `waiting` ends
 */
export function usePlaceholderShown(waiting) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!waiting || shown) return undefined;
    const id = setInterval(() => {
      if ([...document.querySelectorAll(PLACEHOLDER)].some(isSeen)) setShown(true);
    }, CHECK_MS);
    return () => clearInterval(id);
  }, [waiting, shown]);
  return shown;
}

/**
 * The same, for a layout that stays mounted across pages: only the page it was
 * entered by takes over from the layout's placeholder.
 *
 * @param {boolean} waiting
 * @param {string} pathname
 * @returns {boolean}
 */
export function useEntryPlaceholderShown(waiting, pathname) {
  const shown = usePlaceholderShown(waiting);
  const [entryPath, setEntryPath] = useState(/** @type {string | null} */ (pathname));
  if (!waiting && entryPath !== null && entryPath !== pathname) setEntryPath(null);
  return shown && !waiting && entryPath === pathname;
}
