// @ts-check
/**
 * Module:   ui/menu-look
 * Purpose:  A menu that opens from a button (account, «⋮» of a row): one box
 *           and one row, red for an action that cannot be taken back.
 * Used by:  Header's user menu, admin/AdminRowMenu.
 * Does NOT: open, place or run the menu's keys.
 * History:  MEH-4467 (28/12/2026)
 */

const INKS = { default: "text-text", muted: "text-fg-muted", danger: "text-danger-600" };

/** The box around the rows. */
export const MENU_BOX = "bg-surface border border-border rounded-md shadow-lg p-1 text-start";

/** @param {"default" | "muted" | "danger"} [tone] @param {boolean} [disabled] */
export function menuRow(tone = "default", disabled = false) {
  const press = disabled ? "opacity-50 cursor-not-allowed" : tone === "danger" ? "hover:bg-danger-50" : "hover:bg-background";
  return `flex w-full min-h-touch items-center gap-3 px-3 py-2 text-start text-sm font-medium rounded-sm transition-colors motion-reduce:transition-none md:min-h-10 focus-ring ${press} ${INKS[tone] ?? INKS.default}`;
}
