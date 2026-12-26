// @ts-check
/**
 * Module:   watch-in-reach
 * Purpose:  Tells a sticky bar when the page's own button stops being
 *           reachable, so the bar takes over at that moment. A button under
 *           the sticky header is on screen for the browser but nobody can
 *           press it: measured 26/12 on an iPhone 15, 72-190px of scroll had
 *           no button at all (MEH-4821).
 * Does NOT: hold state or decide what the bar shows. Something that must only
 *           react once the element is ABOVE the header: lib/use-scrolled-past.js.
 * Related:  hooks/useStickyBar.js (business page), RegistrationOverlays
 *           `useInView` (event, workshop, group buy, rescue bag),
 *           join/JoinStickyBar.jsx.
 */

/** Marks the button inside a larger block. The block around it (channels,
 * a question link) stays on screen long after the button has gone. */
export const INLINE_CTA = "[data-inline-cta]";

// Half of a 48px button: with less than that showing under the header the
// button counts as gone.
const HALF_BUTTON_PX = 24;

/**
 * @param {Element} block  the button, or a block that holds an INLINE_CTA
 * @param {(inReach: boolean, entry: IntersectionObserverEntry, topInset: number) => void} onChange
 * @param {{ bottom?: number }} [options]  px covered at the bottom of the screen
 * @returns {() => void} stop watching
 */
export function watchInReach(block, onChange, { bottom = 0 } = {}) {
  const el = block.querySelector(INLINE_CTA) ?? block;
  /** @type {IntersectionObserver | undefined} */
  let io;
  /** @type {number | undefined} */
  let watched;
  const watch = () => {
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
    const topInset = Math.round(header) + HALF_BUTTON_PX;
    if (topInset === watched) return;
    watched = topInset;
    io?.disconnect();
    io = new IntersectionObserver(
      (entries) => {
        // One call can carry several entries, oldest first; the last is now.
        const entry = entries[entries.length - 1];
        if (entry) onChange(entry.isIntersecting, entry, topInset);
      },
      { threshold: 0, rootMargin: `-${topInset}px 0px -${bottom}px 0px` },
    );
    io.observe(el);
  };
  watch();
  // The header publishes its height after its first paint and changes it with
  // the width of the screen.
  const headerEl = document.querySelector("[data-chrome-track]");
  const resize = headerEl && typeof ResizeObserver !== "undefined" ? new ResizeObserver(watch) : null;
  if (resize && headerEl) resize.observe(headerEl);
  return () => {
    io?.disconnect();
    resize?.disconnect();
  };
}
