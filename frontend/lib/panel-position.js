// @ts-check
/**
 * Module:   panel-position
 * Purpose:  Viewport-fit geometry shared by every portaled, `position: fixed`
 *           panel — the one owner of "does this panel fit below its trigger,
 *           and where does it go when it doesn't".
 * Does NOT: measure anything itself, except `boundaryRect`, which reads the one
 *           box a caller names, and `clearBand`, which reads the site's pinned
 *           bars. Callers pass rects they measured; the rest
 *           are pure functions so they can be unit-tested without a layout
 *           engine (jsdom reports every rect as 0, so a component test cannot
 *           cover this at all — see __tests__/AdminRowMenuViewportFit.test.js).
 * Related:  components/ui/Popover.jsx (overlay placement — owns `clamp`'s
 *           original definition, moved here) ·
 *           components/admin/AdminRowMenu.jsx (row kebab)
 * History:  MEH-2230 — AdminRowMenu pinned `top` to `triggerRect.bottom + gap`
 *           with no viewport reference at all (`window.innerHeight` appeared
 *           zero times in the file), while clamping the INLINE axis via
 *           `window.innerWidth`. Measured at 375x812 on /admin/producers: the
 *           panel opened 77px below the fold for the FIRST row and 1457px
 *           below it for the last, and scrolling to reach it fired the
 *           capture-phase close handler — so there was no way to reach it.
 *           Popover already solved the same problem correctly; extracting
 *           rather than re-implementing keeps one owner (Smell #1).
 */

// `max` is floored at `min` so a panel larger than the viewport degrades to
// "pinned at the near edge" instead of inverting the clamp.
export const clamp = (min, value, max) =>
  Math.min(Math.max(value, min), Math.max(min, max));

/**
 * The box an overlay must clear: the avoid element's, else the trigger's.
 * Shared by ui/Popover and ui/Tooltip (MEH-4467): reading the ref inside a
 * plain function keeps that read out of the component's render body.
 *
 * @param {{current: Element | null} | null | undefined} avoidRef
 * @param {DOMRect} triggerRect
 * @returns {DOMRect}
 */
export function boundaryRect(avoidRef, triggerRect) {
  return avoidRef?.current?.getBoundingClientRect() ?? triggerRect;
}

// Distance between the trigger edge and the panel (mirrors the pre-portal
// `mt-1` = 0.25rem), and the minimum distance from any viewport edge.
export const MENU_GAP_PX = 4;
export const MENU_PAD_PX = 8;

// The bars pinned to a screen edge that are drawn OVER a row menu (their
// z-index is higher, tailwind.config.js Z_INDEX).
const BARS_OVER_A_MENU = ".z-header, .z-bottom-nav, .z-cookie-banner";

/**
 * The part of the screen no pinned bar covers: from the bottom of the header to
 * the top of the cookie notice or the bottom navigation. MEH-4821: a row menu
 * low on the page fitted the window but opened under the cookie notice, so its
 * last item could not be tapped until the notice was answered.
 *
 * @returns {{top: number, bottom: number}} viewport coords, in px.
 */
export function clearBand() {
  const screen = window.innerHeight;
  let top = 0;
  let bottom = screen;
  for (const bar of document.querySelectorAll(BARS_OVER_A_MENU)) {
    const r = bar.getBoundingClientRect();
    // Not drawn at this width, or a sticky bar still below its sticking point.
    if (!r.height || r.bottom <= 0 || r.top >= screen) continue;
    if (r.top <= 0) top = Math.max(top, r.bottom);
    else if (getComputedStyle(bar).position === "fixed") bottom = Math.min(bottom, r.top);
  }
  return { top, bottom };
}

/**
 * Where the top edge of a fixed panel goes, given its trigger and its own
 * measured height. Prefers below the trigger, flips above when there is no
 * room, and clamps into the viewport when neither side fits.
 *
 * @param {{top: number, bottom: number}} triggerRect — viewport coords.
 * @param {number} panelHeight — the panel's measured height, in px.
 * @param {number} viewportHeight — the lowest usable y: `clearBand().bottom`.
 * @param {number} [gap]
 * @param {number} [pad]
 * @param {number} [viewportTop] — the highest usable y: `clearBand().top`.
 * @returns {number} the `top` value, in px.
 */
export function computeMenuTop(
  triggerRect,
  panelHeight,
  viewportHeight,
  gap = MENU_GAP_PX,
  pad = MENU_PAD_PX,
  viewportTop = 0,
) {
  const below = triggerRect.bottom + gap;
  if (below + panelHeight <= viewportHeight - pad) return below;

  // No room below — flip above the trigger, but only if the panel fully fits
  // there. A partial flip would trade one off-screen edge for the other.
  const above = triggerRect.top - gap - panelHeight;
  if (above >= viewportTop + pad) return above;

  // Fits neither side (a panel taller than the space around the trigger):
  // pin it inside the viewport rather than letting it run off the bottom.
  return clamp(viewportTop + pad, below, viewportHeight - panelHeight - pad);
}

/**
 * The panel's inline-END offset (CSS `inset-inline-end`), clamped so the whole
 * panel stays inside the viewport. MEH-2587: the row kebab pinned its end edge
 * to the trigger's end edge with no width check. That only fits while the
 * trigger sits near the viewport's end edge (the desktop table, actions column
 * last). In the phone card layout (`.table-stack`, MEH-2426) the trigger sits
 * mid-card, so in RTL the panel ran ~50px off the right edge of a 375 screen
 * and the actions in it could not be tapped.
 *
 * Works in either direction: `preferred` is the distance from the viewport's
 * inline-end edge (RTL: left, LTR: right), so the clamp is the same maths.
 *
 * @param {number} preferred — trigger-aligned offset from the inline-end edge.
 * @param {number} panelWidth — the panel's measured width, in px.
 * @param {number} viewportWidth — `document.documentElement.clientWidth`.
 * @returns {number} the `inset-inline-end` value, in px.
 */
export function computeMenuInlineEnd(
  preferred,
  panelWidth,
  viewportWidth,
  pad = MENU_PAD_PX,
) {
  return clamp(pad, preferred, viewportWidth - panelWidth - pad);
}
