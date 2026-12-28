// @ts-check
/**
 * Module:   motion-layer
 * Purpose:  What the small decorative movements share: may this browser move
 *           at all, and a fixed layer over the page to draw them on.
 * Related:  lib/save-bloom.js, lib/fly-to-cart.js, components/ui/RollingAmount.jsx
 * History:  23/12/2026, moved out of save-bloom.js when the photo that flies
 *           to the bag became its second user.
 */
import { prefersReducedMotion } from "@/lib/reduced-motion";

/** False on the server, without the Web Animations API, and under reduced motion. */
export function canAnimate() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof Element === "undefined" || typeof Element.prototype.animate !== "function") return false;
  return !prefersReducedMotion();
}

/** @type {Map<string, HTMLDivElement>} */
const layers = new Map();

/**
 * A fixed layer that clips. Absolute boxes at the edge of a phone screen would
 * otherwise widen the page and the browser zooms out (measured in the 07/12
 * mockup). One per name.
 * @param {string} name
 * @param {string} zIndex the `var(--z-…)` of its token, written out by the caller
 *   so the z-index ledger test can see who uses which
 */
export function motionLayer(name, zIndex) {
  const kept = layers.get(name);
  if (kept?.isConnected) return kept;
  const el = document.createElement("div");
  el.setAttribute("aria-hidden", "true");
  el.setAttribute(`data-${name}-layer`, "");
  Object.assign(el.style, {
    position: "fixed",
    inset: "0",
    overflow: "hidden",
    pointerEvents: "none",
    zIndex,
  });
  document.body.appendChild(el);
  layers.set(name, el);
  return el;
}
