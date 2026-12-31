/* eslint-disable testing-library/no-node-access, testing-library/no-manual-cleanup -- it looks at the element a test pressed, no query fits; and it throws in afterEach, before the library's own cleanup */
/**
 * Module:   press-by-name
 * Purpose:  Fails a test that presses a control a person could not press by
 *           name: a button, link or field that is hidden, or that has no name.
 *           A test finds it by its data-testid and passes; someone who listens
 *           to the page (a screen reader) hears «button» and nothing more.
 *           press(control) opens the closed part first, as a person would.
 * Touches:  listens to every click in the test's page; changes nothing.
 * Does NOT: count a press on a disabled control (a test may show that nothing
 *           happens), on something that is no control (the backdrop of a
 *           window), or on a file field or a download link that the site's own
 *           button presses, or on an arrow meant for the mouse alone
 *           (aria-hidden and out of the Tab order: a person who listens moves
 *           along the row itself).
 *           Does NOT see what only CSS hides: the suite loads none.
 * Related:  __tests__/setup.js (installs it), __tests__/PressByName.test.jsx,
 *           docs/testing/checklist.md question 18
 * History:  Refs MEH-4467 (creation, 31/12/2026)
 */
import { cleanup, fireEvent, isInaccessible } from "@testing-library/react";
import { toHaveAccessibleName } from "@testing-library/jest-dom/matchers";
import { afterEach } from "vitest";

const CONTROL =
  "button,a[href],input,select,textarea,summary,[role=button],[role=link],[role=option],[role=tab]," +
  "[role=menuitem],[role=menuitemradio],[role=menuitemcheckbox],[role=radio],[role=checkbox],[role=switch],[role=combobox]";

// The matcher itself and not expect(...): a press must not count as an assertion
// (`expect.requireAssertions` in vitest.config.js).
const hasName = (/** @type {Element} */ el) => toHaveAccessibleName.call({ isNot: false }, el).pass;

const tag = (/** @type {Element} */ el) => /** @type {Element} */ (el.cloneNode(false)).outerHTML.replace(/ class="[^"]*"/, "");

/** A closed <details> that this sits in: jsdom does not hide what is inside one.
 * @param {Element} el @returns {Element | null} */
function closedDetails(el) {
  const details = el.closest("details:not([open])");
  if (!details) return null;
  const summary = el.closest("summary");
  return summary?.parentElement === details ? closedDetails(/** @type {Element} */ (details.parentElement)) : details;
}

/** The outermost part that hides this control, or null when it is open to all.
 * @param {Element} control */
export function hiddenBy(control) {
  if (!isInaccessible(control)) return closedDetails(control);
  let el = control;
  while (el.parentElement && isInaccessible(el.parentElement)) el = el.parentElement;
  return el;
}

/** Why no person could press this by name, or null.
 * @param {Element} target the element that was pressed */
export function whyNotPressable(target) {
  const control = target.closest(CONTROL);
  if (!control || control.matches('input[type=file],a[download],[aria-hidden=true][tabindex="-1"]')) return null;
  const hider = hiddenBy(control);
  if (hider) return `pressed while hidden: ${tag(control)}, inside ${tag(hider)}`;
  if (!hasName(control)) return `has no name (text, aria-label or a label): ${tag(control)}`;
  return null;
}

/** Press as a person does: first open what the control sits in, with the page's
 * own button or tab for it, then press. @param {Element} control */
export function press(control) {
  for (let hider = hiddenBy(control); hider; hider = hiddenBy(control)) {
    const opener = hider.matches("details")
      ? hider.querySelector(":scope > summary")
      : hider.id && document.querySelector(`[aria-controls="${CSS.escape(hider.id)}"], [role=tab][id="${hider.getAttribute("aria-labelledby") ?? ""}"]`);
    if (!opener) throw new Error(`Nothing on the page opens ${tag(hider)}`);
    fireEvent.click(opener);
    if (hiddenBy(control) === hider) throw new Error(`Pressing ${tag(opener)} did not open ${tag(hider)}`);
  }
  fireEvent.pointerDown(control); // a finger or a mouse, which some lists tell from an arrow key
  fireEvent.pointerUp(control);
  fireEvent.click(control);
}

export function installPressByName() {
  if (typeof document === "undefined") return; // a node-environment test file
  /** @type {Set<string>} */
  const faults = new Set();
  document.addEventListener("click", (event) => {
    const why = whyNotPressable(event.target);
    if (why) faults.add(why);
  }, true);
  afterEach(() => {
    if (!faults.size) return;
    const said = [...faults].join("\n  ");
    faults.clear();
    // A throw here skips the library's own cleanup (see window-words.js).
    cleanup();
    throw new Error(
      `The test pressed a control that a person could not press by name:\n  ${said}\n` +
        "Hidden: press() from __tests__/helpers/press-by-name.js opens the part first. " +
        "No name: name it on the site; a stand-in in the test gets an aria-label.",
    );
  });
}
