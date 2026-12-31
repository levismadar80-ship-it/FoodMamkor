// @ts-check
"use client";

/**
 * Module:   FocusedFieldInView
 * Purpose:  What gets the focus is on screen: in Safari a text field is not
 *           left under the sticky header or cut by the foot of the screen,
 *           and in every browser a tab, chip or
 *           card the keyboard reaches in a row that scrolls sideways is not
 *           left cut off at the row's edge.
 * Why:      globals.css gives every control a `scroll-margin-top` for this, and
 *           Chrome follows it. For a text field Safari scrolls to the text
 *           cursor instead and ignores the margin, so Shift+Tab, or a form that
 *           moves to its first empty field, stopped 12 px above the top of the
 *           screen (measured in WebKit on /recommend, 25/12), and Tab left a
 *           text box with only its first lines in view (/admin/producers/new, 30/12).
 *           Chrome too follows the cursor in a text box of several lines: Tab
 *           to a recipe's steps on a phone left the rest under the bottom bar
 *           (measured in Chromium, 29/12).
 *           For a control that is partly in view the browser does not scroll
 *           a sideways row at all: on /admin at 390px a tab got the focus with
 *           6 of its 117px showing (measured in Chromium, 25/12).
 * Does NOT: move a row for a mouse or finger press (the click would be lost), or
 *           a field that is already whole on screen, one inside a
 *           dialog or in a bar that sticks to the top, or any other control.
 *           DO NOT use `scroll-padding-top` on <html> instead: it adds to
 *           every `scroll-mt-*` the sections carry.
 * Related:  app/globals.css (WCAG 2.4.11 block) ·
 *           e2e/flows/88-focus-not-covered.spec.ts.
 * History:  MEH-4467 (creation, the nightly iPhone run of 25/12; 27/12 a
 *           non-element target is ignored, Sentry JAVASCRIPT-NEXTJS-31).
 */
import { useEffect } from "react";
import { isTextEntry } from "@/lib/text-entry";

/** The nearest box around `el` that scrolls sideways now. @param {HTMLElement} el */
function sidewaysRow(el) {
  for (let box = el.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollWidth > box.clientWidth && /auto|scroll/.test(getComputedStyle(box).overflowX)) return box;
  }
  return null;
}

/** @param {HTMLElement} el */
function showWholeInRow(el) {
  if (!el.matches(":focus-visible")) return;
  const row = sidewaysRow(el);
  if (!row) return;
  requestAnimationFrame(() => {
    if (document.activeElement !== el) return;
    const style = getComputedStyle(row);
    const edge = row.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    // `scroll-padding` is where the row says its arrows and fade sit.
    const left = edge.left + (Number.parseFloat(style.scrollPaddingLeft) || 0);
    const right = edge.right - (Number.parseFloat(style.scrollPaddingRight) || 0);
    // "start", not "nearest": a row with scroll-snap pulls "nearest" back.
    if (box.left < left || box.right > right) el.scrollIntoView({ inline: "start", block: "nearest", behavior: "instant" });
  });
}

/** What a finger or a mouse button is holding down now: moving a field then would select its text. @type {EventTarget | null} */
let held = null;
/** @param {PointerEvent} event */
const onPress = (event) => { held = event.target; };
const onLetGo = () => { held = null; };

/** @param {FocusEvent} event */
function onFocusIn(event) {
  // MEH-4467: `focusin` can be dispatched on the document itself, which has no
  // `matches` or `closest` (Sentry JAVASCRIPT-NEXTJS-31).
  if (!(event.target instanceof Element)) return;
  const field = /** @type {HTMLElement} */ (event.target);
  showWholeInRow(field);
  if (!isTextEntry(field) || field.closest('[role="dialog"], [data-top-bar]')) return;
  const pressed = held === field;
  // The browser's own scroll comes after this event.
  requestAnimationFrame(() => {
    if (document.activeElement !== field) return;
    const page = getComputedStyle(document.documentElement);
    const header = Number.parseFloat(page.getPropertyValue("--chrome-top")) || 0;
    // globals.css keeps the room of the bottom bar as the page's scroll padding.
    const foot = window.innerHeight - (Number.parseFloat(page.scrollPaddingBottom) || 0);
    const { top, bottom, left, width } = field.getBoundingClientRect();
    // A bar under the header (dashboard tabs, section links) covers the first
    // lines of a tall text box the same way: there the browser follows the text
    // cursor, which can already be in view below the bar.
    const underABar = () => document.elementFromPoint(left + width / 2, top + 2)?.closest("[data-top-bar]");
    if (top < header || underABar() || (bottom > foot && !pressed)) field.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
}

export default function FocusedFieldInView() {
  useEffect(() => {
    /** @type {Array<[string, any]>} */
    const heard = [["focusin", onFocusIn], ["pointerdown", onPress], ["pointerup", onLetGo], ["pointercancel", onLetGo]];
    for (const [name, answer] of heard) document.addEventListener(name, answer, true);
    return () => {
      for (const [name, answer] of heard) document.removeEventListener(name, answer, true);
    };
  }, []);
  return null;
}
