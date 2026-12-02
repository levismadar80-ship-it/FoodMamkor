// @ts-check
/**
 * Module:   reveal-gate-inline
 * Purpose:  MEH-4135 — the scroll reveal of components/FadeInSection.jsx
 *           fails visible. A `.reveal` block is hidden (opacity 0, slid down)
 *           only under `html[data-reveal]`, and this <head> script is the
 *           only thing that sets it, before the first paint, and only when
 *           the browser has what the reveal needs (IntersectionObserver).
 *           No JS, an old browser → the attribute is never set and every
 *           block is drawn where it is, in the server HTML.
 *
 *           Failsafe: the app's JS may still never run (a chunk that fails to
 *           load, a crash before hydration). components/RevealReady.jsx, in
 *           the layout of every page, sets `window.__revealReady` once the
 *           app runs; if that has not happened REVEAL_GATE_TIMEOUT_MS after
 *           this script ran, the attribute is removed and every block shows,
 *           without the fade.
 *
 *           Precedent: v1.5.28, a ref that watched nothing left the business
 *           page «אודות» at opacity 0 for every visitor (MEH-4129). The same
 *           "hide only once JS has proved itself" shape is what AOS, Webflow
 *           (`w-mod-js`) and Modernizr's `no-js` → `js` class do.
 * Related:  app/globals.css (`[data-reveal] .reveal…` rules),
 *           lib/prehydration-flags-inline.js (same idea, other flags).
 *
 * CSP: script-src already allows 'unsafe-inline' (next.config.js).
 */

/** How long the app has to hydrate before the reveal gives up hiding. */
export const REVEAL_GATE_TIMEOUT_MS = 4000;

export const REVEAL_GATE_SCRIPT = `(function(){try{if(!("IntersectionObserver" in window))return;var d=document.documentElement;d.setAttribute("data-reveal","");setTimeout(function(){if(!window.__revealReady)d.removeAttribute("data-reveal")},${REVEAL_GATE_TIMEOUT_MS})}catch(e){}})();`;
