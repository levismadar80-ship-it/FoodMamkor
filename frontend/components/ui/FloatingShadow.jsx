// @ts-check
/**
 * Module:   FloatingShadow
 * Purpose:  The soft shadow of the phone's floating shapes, drawn UNDER the
 *           shape: the search, the assistant and the cart in the top row carry
 *           the same shadow as the bottom bar (Sapir 28/12/2026).
 * Does NOT: define the shadow (`.shadow-floating-bar`, app/globals.css), nor
 *           draw it from md up, where the header is one flat line.
 * Related:  components/BottomNav.jsx · e2e/flows/102-top-bottom-bars-match.spec.ts
 *
 * The shape needs `relative` and no z-index; the row that holds the shapes
 * needs `max-md:isolate`. With the shadow on the shape itself, each one would
 * shade the white of the neighbour before it.
 */

/** How a floating shape answers a finger, as the bottom bar's pill does: it
 *  swells a little. For the shape itself, whether it is one button or holds a few. */
export const FLOATING_PRESS = "max-md:motion-safe:transition-transform max-md:motion-safe:duration-200 max-md:motion-safe:ease-quart " +
  "max-md:motion-safe:active:scale-x-[1.032] max-md:motion-safe:active:scale-y-[1.04] " +
  "max-md:motion-safe:has-[:active]:scale-x-[1.032] max-md:motion-safe:has-[:active]:scale-y-[1.04]";

/** The icon under the finger dims, as in the bottom bar. Its button is a `group`. */
export const FLOATING_ICON = "transition-opacity duration-[120ms] max-md:group-active:opacity-60";

export default function FloatingShadow() {
  return <span aria-hidden="true" data-floating-shadow="" className="pointer-events-none absolute inset-0 -z-10 rounded-full shadow-floating-bar md:hidden" />;
}
