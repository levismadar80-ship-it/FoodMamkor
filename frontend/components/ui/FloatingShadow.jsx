// @ts-check
/**
 * Module:   FloatingShadow (FloatingShape)
 * Purpose:  The one floating shape of the phone's two bars: white, round ends,
 *           the soft shadow, a swell under the finger. The bottom bar's pill
 *           and cart, and the top row's search, assistant and cart, are all
 *           this shape, one for each job (Sapir 28/12/2026: «שתשתמש פשוט
 *           באותה רכיב משותף»). So are the round buttons that float over a page
 *           or the map: back to top, near me, the map's key.
 * Does NOT: set a size, hold an icon, or draw anything from md up, where the
 *           header is one flat line. The cream that fades behind both bars
 *           is `.floating-fade-*` (app/globals.css).
 * Related:  components/BottomNav.jsx · components/BottomNavCart.jsx ·
 *           components/DiscoverySearchBar.jsx · e2e/flows/102-top-bottom-bars-match.spec.ts
 *
 * The shadow is a span UNDER the shape: on the shape itself, each one would
 * shade the white of the neighbour before it. So the row that holds the shapes
 * needs a stacking context (`max-md:isolate`), and a shape sets no z-index.
 */

import { forwardRef } from "react";

/** Its answer to a finger, whether the shape is one button or holds a few. The
 * logo beside the shapes has no fill, and answers the same way. */
export const FLOATING_PRESS = "max-md:motion-safe:transition-transform max-md:motion-safe:duration-200 max-md:motion-safe:ease-quart " +
  "max-md:motion-safe:active:scale-x-[1.032] max-md:motion-safe:active:scale-y-[1.04] " +
  "max-md:motion-safe:has-[:active]:scale-x-[1.032] max-md:motion-safe:has-[:active]:scale-y-[1.04] " +
  // The bottom bar answers the finger itself, so iOS has no :active there.
  "max-md:motion-safe:data-[held]:scale-x-[1.032] max-md:motion-safe:data-[held]:scale-y-[1.04]";

/** The icon under the finger dims. Its button is a `group`. */
export const FLOATING_ICON = "transition-opacity duration-[120ms] max-md:group-active:opacity-60";

/** `position`: a button that floats by itself names its own. `framed`: from md
 * up, where the bars are flat, it is a round button with a line of its own.
 * @type {import("react").ForwardRefExoticComponent<{ as?: import("react").ElementType, position?: "relative" | "absolute" | "fixed", framed?: boolean, className?: string, children: import("react").ReactNode, [prop: string]: any }>} */
const FloatingShape = forwardRef(function FloatingShape({ as: Tag = "div", position = "relative", framed = false, className = "", children, ...rest }, ref) {
  return (
    <Tag ref={ref} {...rest} className={`${position} rounded-full max-md:bg-surface ${framed ? "md:border md:border-border md:bg-surface md:transition-colors md:hover:bg-green-50" : ""} ${FLOATING_PRESS} ${className}`}>
      <span aria-hidden="true" data-floating-shadow="" className="pointer-events-none absolute inset-0 -z-10 rounded-full shadow-lg md:hidden" />
      {children}
    </Tag>
  );
});

export default FloatingShape;
