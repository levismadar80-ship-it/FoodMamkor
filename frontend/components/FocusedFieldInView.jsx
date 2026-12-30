// @ts-check
"use client";

/**
 * Module:   FocusedFieldInView
 * Purpose:  What gets the focus is on screen: in Safari a text field is not
 *           left under the sticky header, in every browser a tall text box is
 *           not left cut at the foot of the screen, and a tab, chip or
 *           card the keyboard reaches in a row that scrolls sideways is not
 *           left cut off at the row's edge.
 * Why:      globals.css gives every control a `scroll-margin-top` for this, and
 *           Chrome follows it. For a text field Safari scrolls to the text
 *           cursor instead and ignores the margin, so Shift+Tab, or a form that
 *           moves to its first empty field, stopped 12 px above the top of the
 *           screen (measured in WebKit on /recommend, 25/12).
 *           Chrome too follows the cursor in a text box of several lines: on a
 *           phone, Tab to a recipe's steps showed the first line and left the
 *           rest under the bottom bar (measured in Chromium, 29/12).
 *           For a control that is partly in view the browser does not scroll
 *           a sideways row at all: on /admin at 390px a tab got the focus with
 *           6 of its 117px showing (measured in Chromium, 25/12).
 * Does NOT: move a row for a mouse or finger press (the click would be lost), or
 *           a field that is already clear of the header, one inside a
 *           dialog or in a bar that sticks to the top, or any other control.
 *           DO NOT use `scroll-padding-top` on <html> instead: it adds to
 *           every `scroll-mt-*` the sections carry.
 * Related:  app/globals.css (WCAG 2.4.11 block) ·
 *           e2e/flows/88-focus-not-covered.spec.ts.
 * History:  MEH-4467 (creation, the nightly iPhone run of 25/12; 27/12 a
 *           non-element target is ignored, Sentry JAVASCRIPT-NEXTJS-31).
 */
import { useEffect } from "react";
import { isTextEntry } from "@/components/IosViewportPin";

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

/** @param {FocusEvent} event */
function onFocusIn(event) {
  // MEH-4467: `focusin` can be dispatched on the document itself, which has no
  // `matches` or `closest` (Sentry JAVASCRIPT-NEXTJS-31).
  if (!(event.target instanceof Element)) return;
  const field = /** @type {HTMLElement} */ (event.target);
  showWholeInRow(field);
  if (!isTextEntry(field) || field.closest('[role="dialog"], [data-top-bar]')) return;
  // The browser's own scroll comes after this event.
  requestAnimationFrame(() => {
    if (document.activeElement !== field) return;
    const page = getComputedStyle(document.documentElement);
    const header = Number.parseFloat(page.getPropertyValue("--chrome-top")) || 0;
    const foot = window.innerHeight - (Number.parseFloat(page.scrollPaddingBottom) || 0);
    const { top, bottom, left, width } = field.getBoundingClientRect();
    // A bar under the header (dashboard tabs, section links) covers the first
    // lines of a tall text box the same way: there the browser follows the text
    // cursor, which can already be in view below the bar.
    const underABar = () => document.elementFromPoint(left + width / 2, top + 2)?.closest("[data-top-bar]");
    // Not under a finger or the mouse: the press would end on another line.
    const cutAtTheFoot = bottom > foot && field.matches("textarea:not(:active)");
    if (top < header || cutAtTheFoot || underABar()) field.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
}

export default function FocusedFieldInView() {
  useEffect(() => {
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);
  return null;
}
