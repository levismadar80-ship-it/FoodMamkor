// @ts-check
/**
 * Module:   tab-stops
 * Purpose:  What the Tab key can really reach inside a dialog, in order: the
 *           list a focus trap wraps on.
 * Why:      A trap that wraps on something Tab never lands on breaks in two
 *           ways (both measured, MEH-4467). First item hidden by CSS: focus()
 *           does nothing, and since the trap swallows the key, a keyboard user
 *           is stuck outside the open window (the filters on a desktop). Last
 *           item a radio that is not the chosen one (tabindex=-1): the real
 *           last stop is not recognised and Tab leaves the window.
 * Does NOT: move focus or listen to keys (hooks/useDialogFocus.js and the
 *           sheets that own their trap).
 * History:  MEH-4467 (creation).
 */
const CANDIDATES =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

/**
 * @param {Element | null | undefined} container
 * @returns {HTMLElement[]}
 */
export function tabStops(container) {
  if (!container) return [];
  return /** @type {HTMLElement[]} */ ([...container.querySelectorAll(CANDIDATES)]).filter(
    // checkVisibility: missing in browsers before 2024 and in jsdom.
    (el) =>
      el.tabIndex >= 0 &&
      (el.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(el).display !== "none"),
  );
}
