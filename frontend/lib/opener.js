// @ts-check
/**
 * Module:   opener
 * Purpose:  What opened this window, and giving the focus back to it. The
 *           focused element alone does not say it: Safari gives a tapped button
 *           no focus (all of iPhone, and a mouse on a Mac), so
 *           `document.activeElement` is <body>, the nearest focusable parent
 *           (<main tabindex=-1>) or the field she typed in before. Focus then
 *           returned to nowhere and a screen reader lost its place (MEH-4467).
 * How:      the last pressed control is remembered from the click itself, and
 *           forgotten once focus moves elsewhere. No clock.
 * Note:     a window whose code loads on demand is pressed open before that
 *           code arrives, so the listener must already be on the page: the root
 *           layout brings it (SignInAgain → useDialogFocus, CookieBanner).
 * Related:  hooks/useDialogFocus.js, lib/use-focus-return.js
 * History:  MEH-4467 (creation). WebKit says it is by design:
 *           https://bugs.webkit.org/show_bug.cgi?id=112968
 */
// Not a bare [tabindex]: <main tabindex=-1> would match a tap on plain text.
const CONTROL = 'a[href], button, input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';

/** @type {{ el: HTMLElement, byPointer: boolean } | null} */
let pressed = null;

if (typeof document !== "undefined") {
  // click, not pointerdown: a swipe that starts on a button opens nothing.
  document.addEventListener("click", (event) => {
    const el = event.target instanceof Element ? event.target.closest(CONTROL) : null;
    // detail 0: Enter in a field clicks the form's button. The field opened it.
    pressed = el instanceof HTMLElement ? { el, byPointer: event.detail > 0 } : null;
  }, true);
  document.addEventListener("focusin", (event) => {
    if (pressed && !(event.target instanceof Node && event.target.contains(pressed.el))) pressed = null;
  }, true);
}

/** The control to give focus back to later; null when nothing on the page holds the place. */
export function currentOpener() {
  const active = document.activeElement;
  const el = pressed?.el;
  if (el?.isConnected && (pressed?.byPointer || !active || active.contains(el))) return el;
  return active instanceof HTMLElement && active !== document.body ? active : null;
}

/**
 * Focus back to the opener. One that left the page, is disabled or hidden takes
 * no focus, silently: then `fallback` names the place.
 * @param {HTMLElement | null | undefined} opener
 * @param {(() => HTMLElement | null | undefined) | null} [fallback]
 */
export function returnFocus(opener, fallback) {
  if (opener?.isConnected) {
    opener.focus();
    if (document.activeElement === opener) return;
  }
  fallback?.()?.focus();
}
