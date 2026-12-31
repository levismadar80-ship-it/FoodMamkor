// @ts-check
"use client";

/**
 * Purpose: Remembers where the visitor was on the home page and restores it on return.
 */
import { splitLocale } from "../i18n/languages.js";
const MAP_SECTION = '[data-testid="home-minimap"]';
const visibleMap = () => [...document.querySelectorAll(MAP_SECTION)].find(el => el.getClientRects().length);

export function homeReturnUrl() {
  return window.location.pathname + window.location.search;
}

/** One snapshot per departure; marked map routes can preserve the on-screen
 * position even if Safari adjusts its native history offset late.
 * @param {"map" | null} anchor
 */
export function stashHomeReturnPosition(anchor = null) {
  try {
    const { sessionStorage: store, scrollY } = window;
    store.setItem("home_scroll_y", String(scrollY));
    store.setItem("home_return_url", homeReturnUrl());
    const section = anchor === "map" ? visibleMap() : null;
    if (section) {
      store.setItem("home_return_anchor", String(section.getBoundingClientRect().top));
    } else {
      store.removeItem("home_return_anchor");
    }
  } catch {
    // The native browser restore still works without storage.
  }
}

export function readHomeReturnAnchor() {
  try {
    // eslint-disable-next-line no-restricted-syntax -- only consulted after a browser history return.
    const stored = window.sessionStorage.getItem("home_return_anchor");
    if (stored === null || stored === "") return null;
    const top = Number(stored);
    return Number.isFinite(top) ? top : null;
  } catch {
    // cannot read: the home page opens at the top
    return null;
  }
}

/**
 * @param {number} targetTop
 * @param {string} url
 * @param {(y: number) => void} restore
 */
export function reconcileHomeMapReturn(targetTop, url, restore) {
  let frame = 0;
  let remaining = 12;
  const input = ["touchstart", "pointerdown", "keydown", "wheel"];
  const cancel = () => {
    window.cancelAnimationFrame(frame);
    for (const type of input) window.removeEventListener(type, cancel, true);
  };
  const check = () => {
    if (homeReturnUrl() !== url) return cancel();
    const section = visibleMap();
    if (section) {
      const delta = section.getBoundingClientRect().top - targetTop;
      if (Math.abs(delta) > 2) restore(window.scrollY + delta);
    }
    if (--remaining > 0) frame = window.requestAnimationFrame(check);
    else cancel();
  };
  for (const type of input) window.addEventListener(type, cancel, { capture: true, passive: true });
  frame = window.requestAnimationFrame(check);
  return cancel;
}

/** Register outside Next's cached page subtree. The browser can restore a
 * history entry before that subtree re-runs its effects, or paint it again
 * without re-mounting the page. Only a matching marked home entry opts in.
 * @param {(y: number) => void} restore
 */
export function trackHomeMapHistory(restore) {
  let stop = /** @type {(() => void) | undefined} */ (undefined);
  const back = () => {
    stop?.();
    try {
      const url = homeReturnUrl();
      if (!/^\/(?:\?|$)/.test(splitLocale(url).bare)) return;
      // eslint-disable-next-line no-restricted-syntax -- reading the saved offset is restricted to a browser history event.
      if (window.sessionStorage.getItem("home_return_url") !== url) return;
      const target = readHomeReturnAnchor();
      if (target !== null) stop = reconcileHomeMapReturn(target, url, restore);
    } catch {
      // Native history still works if storage is blocked.
    }
  };
  const pageShow = (/** @type {PageTransitionEvent} */ event) => { if (event.persisted) back(); };
  window.addEventListener("popstate", back, true);
  window.addEventListener("pageshow", pageShow);
  return () => {
    stop?.();
    window.removeEventListener("popstate", back, true);
    window.removeEventListener("pageshow", pageShow);
  };
}
