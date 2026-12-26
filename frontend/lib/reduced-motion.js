// @ts-check
/**
 * Module:   reduced-motion
 * Purpose:  One answer to «may this scroll glide?». A scroll called from code
 *           with a literal "smooth" ignores the CSS off-switch in globals.css
 *           (@media prefers-reduced-motion), so it asks here instead.
 * Does NOT: follow a change of the setting while a page is open: it is read at
 *           each call, and a scroll is one moment.
 * Related:  eslint-rules/structural.mjs `reduced-motion-scroll` (a literal
 *           "smooth" is refused); lib/motion-layer.js (drawn decorations).
 * History:  MEH-4467 (skills sweep 24/12: 16 calls glided anyway).
 */

/** True when the visitor asked the device for less motion. False on the server. */
export function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
}

/** @returns {"auto" | "smooth"} the `behavior` for scrollIntoView / scrollTo / scrollBy */
export function scrollBehavior() {
  return prefersReducedMotion() ? "auto" : "smooth";
}
