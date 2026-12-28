// @ts-check
/**
 * focusWhenShown — `ref` for the words that replace a form once it was sent.
 *
 * The send button that held the focus is gone with the form, so a screen reader
 * says nothing: the focus goes to the new words, and they are read out. The
 * element needs `tabIndex={-1}` and `focus:outline-none`. A plain function and
 * not an inline one, so React calls it once, when the element appears.
 *
 * Related: e2e/flows/97-every-form.spec.ts (fails a form whose thanks are silent).
 * History: MEH-4467 (creation).
 *
 * @param {HTMLElement | null} el
 */
export const focusWhenShown = (el) => el?.focus({ preventScroll: true });
