// @ts-check
/**
 * Module:   surface-look
 * Purpose:  The one table of what a surface on a screen may look like: its
 *           ground, its line and its corner, by name. ui/Box, ui/Badge and
 *           ui/IconCircle draw from it, and a class kept in a constant, in a
 *           condition or on a part that takes a className calls it. So a colour
 *           or a corner changes here, in one line.
 * Does NOT: pad, lay out or set a text colour (but for words on the brand
 *           green). A button is ui/button-look.js, a field ui/field.jsx, what
 *           floats over the page ui/floating-panel.js, a mark on a photo
 *           ui/overlay-icon-button.js.
 * Related:  scripts/codemods/surface.mjs (moves a hand-drawn one here) ·
 *           scripts/qa/drawn-by-hand.mjs (finds what is left) · docs/DESIGN.md
 * History:  MEH-4821 (creation; the idea of a box that takes token names only
 *           is Polar's Orbit `Box` and its lint rule).
 */
const GROUND = {
  line: "", white: "bg-surface", cream: "bg-background", sand: "bg-background-alt", green: "bg-green-50",
  tint: "bg-primary/5", gold: "bg-accent/10", solid: "bg-primary text-white", warning: "bg-warning-50", danger: "bg-danger-50", alert: "bg-danger-600 text-white",
  floating: "bg-surface-floating", ink: "bg-text text-white",
  lines: "bg-border", // shows through the 1px gaps of a grid, as the lines between its cells
};
const LINE = {
  none: "", plain: "border border-border", green: "border border-primary/30", strong: "border border-primary",
  gold: "border border-accent/30", warning: "border border-warning-300", danger: "border border-danger-200", control: "border border-control",
};
const CORNER = { row: "rounded-md", card: "rounded-lg", field: "rounded-sm", round: "rounded-full", picture: "rounded-xl" };
/** The line a ground comes with when none is named. @type {Partial<Record<keyof typeof GROUND, keyof typeof LINE>>} */
const OWN_LINE = { tint: "green", gold: "gold", warning: "warning", danger: "danger", solid: "none", ink: "none", alert: "none" };

/** @typedef {keyof typeof GROUND} SurfaceTone @typedef {keyof typeof LINE} SurfaceLine @typedef {keyof typeof CORNER} SurfaceCorner */

/**
 * @param {SurfaceTone} [tone] line (a frame, no ground) · white · cream · sand · green · tint (stands out) ·
 *   gold (the team's word) · warning · danger · solid (the brand green) · floating (over
 *   the page or the map) · ink (a hint) · alert (something failed) · lines
 * @param {SurfaceCorner} [corner] row 12px · card 16px · field 8px · round · picture 20px
 * @param {SurfaceLine} [line] its own by default; `none` for the ground alone
 */
export const surfaceLook = (tone = "line", corner = "row", line = OWN_LINE[tone] ?? "plain") =>
  [LINE[line], GROUND[tone], CORNER[corner]].filter(Boolean).join(" ");

/** A white panel on a wide screen only: on a phone a form is the page itself. */
export const WIDE_PANEL = "md:rounded-lg md:border md:border-border md:bg-surface";

/** A photo at the head of a page: edge to edge on a phone, with corners beside the page's margins. */
export const WIDE_PICTURE = "overflow-hidden bg-background-alt md:rounded-xl";

/** The veil behind a window, on the whole screen. */
export const SCRIM = "fixed inset-0 bg-black/40 enter-scrim";

/** A sheet that comes down from the top of a phone (search). */
export const PHONE_SHEET_TOP = "rounded-b-xl shadow-xl";

/** The three sizes of a small label. With `surfaceLook(tone, "round")`. */
export const LABEL = {
  xs: "inline-flex items-center px-1.5 py-0.5 text-compact font-medium",
  sm: "inline-flex items-center px-2.5 py-0.5 text-compact font-medium",
  md: "inline-flex items-center px-3 py-1 text-sm font-medium",
};

export { GROUND as SURFACE_GROUNDS, LINE as SURFACE_LINES, CORNER as SURFACE_CORNERS };
