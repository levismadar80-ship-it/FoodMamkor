// @ts-check
/**
 * Module:   tab-stops
 * Purpose:  What the Tab key can really reach inside a dialog, in order, and
 *           the one rule that keeps Tab inside it (the focus trap's step).
 * Why:      A trap that wraps on something Tab never lands on breaks in two
 *           ways (both measured, MEH-4467). First item hidden by CSS: focus()
 *           does nothing, and since the trap swallows the key, a keyboard user
 *           is stuck outside the open window (the filters on a desktop). Last
 *           item a radio that is not the chosen one (tabindex=-1): the real
 *           last stop is not recognised and Tab leaves the window.
 * Does NOT: listen to keys, choose the first focus or give it back
 *           (hooks/useDialogFocus.js and the sheets that open their own way).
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

/**
 * One key press of a focus trap: Tab on the last stop goes to the first,
 * Shift+Tab on the first (or on the window itself) goes to the last, and focus
 * that has left the window (a press on the scrim, a removed button) is pulled
 * back in. Any other key, or a window that is not on screen: nothing.
 * @param {KeyboardEvent} e
 * @param {Element | null | undefined} container
 * @param {HTMLElement[]} [stops]  when the caller leaves some of them out
 */
export function keepTabInside(e, container, stops = tabStops(container)) {
  if (e.key !== "Tab" || !container) return;
  const now = document.activeElement;
  const [first] = stops;
  const last = stops.at(-1);
  if (!first || !last) {
    e.preventDefault(); // nothing to stop on yet: stay, do not walk the page behind
    return;
  }
  const outside = !container.contains(now);
  if (e.shiftKey && (now === first || now === container || outside)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && (now === last || outside)) {
    e.preventDefault();
    first.focus();
  }
}
