// @ts-check
/**
 * Module:   FloatingShadow (FloatingShape, FloatingTools)
 * Purpose:  The one floating shape of the phone's two bars: white, round ends,
 *           the soft shadow, a swell under the finger. The bottom bar's pill
 *           and cart, and the top row's search and tools, are all this shape
 *           (Sapir 28/12/2026: «שתשתמש פשוט באותה רכיב משותף»).
 * Does NOT: set a size, hold an icon, or draw anything from md up, where the
 *           header is one flat line. The shadow's own values are
 *           `.shadow-floating-bar`, and the cream that fades behind both bars
 *           is `.floating-fade-*` (app/globals.css).
 * Related:  components/BottomNav.jsx · components/BottomNavCart.jsx ·
 *           components/DiscoverySearchBar.jsx · e2e/flows/102-top-bottom-bars-match.spec.ts
 *
 * The shadow is a span UNDER the shape: on the shape itself, each one would
 * shade the white of the neighbour before it. So the row that holds the shapes
 * needs a stacking context (`max-md:isolate`), and a shape sets no z-index.
 */

/** Its answer to a finger, whether the shape is one button or holds a few. */
const PRESS = "max-md:motion-safe:transition-transform max-md:motion-safe:duration-200 max-md:motion-safe:ease-quart " +
  "max-md:motion-safe:active:scale-x-[1.032] max-md:motion-safe:active:scale-y-[1.04] " +
  "max-md:motion-safe:has-[:active]:scale-x-[1.032] max-md:motion-safe:has-[:active]:scale-y-[1.04]";

/** The icon under the finger dims. Its button is a `group`. */
export const FLOATING_ICON = "transition-opacity duration-[120ms] max-md:group-active:opacity-60";

/** @param {{ as?: import("react").ElementType, className?: string, children: import("react").ReactNode, [prop: string]: any }} props */
export default function FloatingShape({ as: Tag = "div", className = "", children, ...rest }) {
  return (
    <Tag {...rest} className={`relative rounded-full max-md:bg-surface ${PRESS} ${className}`}>
      <span aria-hidden="true" data-floating-shadow="" className="pointer-events-none absolute inset-0 -z-10 rounded-full shadow-floating-bar md:hidden" />
      {children}
    </Tag>
  );
}

/** The round buttons at the end of the top row in one shape, apart from the
 * search (Sapir 28/12: «למה לא הפרדת כמו כאן?»). It is drawn only while it holds
 * a tool (`data-floating-tool`), and from md up it is not there at all.
 * @param {{ children: import("react").ReactNode, className?: string }} props */
export function FloatingTools({ children, className = "" }) {
  return (
    <FloatingShape data-floating-tools="" className={`flex h-11 shrink-0 max-md:[&:not(:has([data-floating-tool]))]:contents max-md:[&:not(:has([data-floating-tool]))>[data-floating-shadow]]:hidden md:contents ${className}`}>
      {children}
    </FloatingShape>
  );
}
