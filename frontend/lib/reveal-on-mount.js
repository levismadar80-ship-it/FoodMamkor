// @ts-check
/**
 * Module:   reveal-on-mount
 * Purpose:  A ref for a message that replaces what was just tapped (a sent
 *           form, a cancelled order). The page keeps its old scroll position,
 *           so the message can land above the screen or under the sticky
 *           header. This brings it to the middle of the screen once.
 * Does NOT: move focus or announce (the message carries role="status").
 */

/** A module-level function, so React calls it on mount only.
 * @param {Element | null} element */
export default function revealOnMount(element) {
  element?.scrollIntoView?.({ block: "center" });
}
