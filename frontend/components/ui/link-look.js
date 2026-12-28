// @ts-check
/**
 * Module:   link-look
 * Purpose:  When a link has a line under it, in one place (Sapir 28/12/2026,
 *           MEH-4467). A link inside a sentence, or one with words only, has a
 *           line all the time. A link with an icon beside its words has none:
 *           the icon already says it can be tapped, and the line comes on hover
 *           and on keyboard focus. The part checks for the icon by itself.
 * Does NOT: set size, weight, place or the focus ring. A drawn button is
 *           ui/button-look.js.
 * Related:  ui/Link.jsx (the default and accent looks); DESIGN.md «Text links
 *           look tappable without hover»; ESLint `design-system/no-line-beside-icon`.
 *
 * @example
 * <ExternalLink className={`${linkLook()} inline-flex gap-1`}>…</ExternalLink>
 */
const LINE =
  "underline decoration-[1.5px] underline-offset-[5px] hover:decoration-current has-[svg]:no-underline has-[svg]:hover:underline has-[svg]:focus-visible:underline";

const INKS = {
  primary: "text-primary hover:text-primary-dark decoration-primary/35",
  accent: "text-accent hover:text-accent decoration-accent/35",
  muted: "text-fg-muted hover:text-text decoration-muted/35",
  danger: "text-danger-600 hover:text-danger-700 decoration-danger-600/35",
  // Beside other small facts: the colour of the text around it.
  inherit: "hover:text-primary decoration-current",
};

/** @param {keyof typeof INKS} [ink] */
export function linkLook(ink = "primary") {
  return `${INKS[ink]} ${LINE}`;
}
