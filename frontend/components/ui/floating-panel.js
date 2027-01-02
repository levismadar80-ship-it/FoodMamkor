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
