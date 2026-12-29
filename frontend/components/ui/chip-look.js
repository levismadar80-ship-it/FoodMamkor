// @ts-check
/**
 * Module:   chip-look
 * Purpose:  The two looks of a pill that is a choice and not an action, in one
 *           place (Sapir 27/12/2026, MEH-4467).
 *             "filter"  narrows what the page shows: a tab of a list, a period,
 *                       a kind. Selected is solid green (DESIGN.md «Discovery chips»).
 *             "answer"  fills a field of a form. Selected is pale green, the look
 *                       of ui/ToggleChips.
 * Does NOT: set aria-pressed, a role or the keyboard: the caller keeps the ones
 *           it has. An action is ui/Button, never a chip.
 * Related:  discovery-chip.js, ToggleChips.jsx (the classes live there).
 *
 * @example
 * <Pressable aria-pressed={on} className={chipLook(on)}>…</Pressable>
 */
import { DISCOVERY_CHIP, DISCOVERY_CHIP_IDLE, DISCOVERY_CHIP_SELECTED } from "./discovery-chip";
import { CHIP, CHIP_OFF, CHIP_ON } from "./ToggleChips";

/**
 * @param {boolean} on
 * @param {"filter" | "answer"} [kind]
 */
export function chipLook(on, kind = "filter") {
  if (kind === "answer") return `${CHIP} ${on ? CHIP_ON : CHIP_OFF}`;
  return `${DISCOVERY_CHIP} ${on ? DISCOVERY_CHIP_SELECTED : DISCOVERY_CHIP_IDLE} focus-ring`;
}
