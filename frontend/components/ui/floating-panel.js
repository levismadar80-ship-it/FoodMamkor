// @ts-check
/**
 * Module:   floating-panel
 * Purpose:  The look of a box that opens under what was pressed and covers the
 *           page: suggestions, a menu, a bubble. One ground, line, corner and
 *           shadow (docs/DESIGN.md «Three shadows», «One radius per surface»).
 * Does NOT: place it, open it or close it (lib/use-dismiss.js closes it).
 * Related:  components/ui/phone-sheet.jsx (the same for a window on a phone),
 *           __tests__/FloatingPanelGuard.test.js.
 * History:  MEH-4821 (creation: seven boxes, four corners).
 */
export const FLOATING_PANEL = "bg-surface-floating border border-border rounded-md shadow-lg";

/** A window that is a sheet or a whole screen on a phone (ui/phone-sheet.jsx) and this box from a width up. */
export const FLOATING_PANEL_MD = "md:bg-surface-floating md:border md:border-border md:rounded-md md:shadow-lg";
export const FLOATING_PANEL_LG = "lg:bg-surface-floating lg:border lg:border-border lg:rounded-md lg:shadow-lg";

/** What is not a box and still floats over the page: a bar, a round button over a map. */
export const FLOATS = "shadow-lg";
