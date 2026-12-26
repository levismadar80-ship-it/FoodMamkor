// @ts-check
"use client";

/**
 * Module:   FocusedFieldInView
 * Purpose:  In Safari, a text field that gets the focus is not left under the
 *           sticky header.
 * Why:      globals.css gives every control a `scroll-margin-top` for this, and
 *           Chrome follows it. For a text field Safari scrolls to the text
 *           cursor instead and ignores the margin, so Shift+Tab, or a form that
 *           moves to its first empty field, stopped 12 px above the top of the
 *           screen (measured in WebKit on /recommend, 25/12).
 * Does NOT: move a field that is already clear of the header, one inside a
 *           dialog or in a bar that sticks to the top, or any other control.
 *           DO NOT use `scroll-padding-top` on <html> instead: it adds to
 *           every `scroll-mt-*` the sections carry.
 * Related:  app/globals.css (WCAG 2.4.11 block) ·
 *           e2e/flows/88-focus-not-covered.spec.ts.
 * History:  MEH-4467 (creation, the nightly iPhone run of 25/12).
 */
import { useEffect } from "react";
import { isTextEntry } from "@/components/IosViewportPin";

/** @param {FocusEvent} event */
function onFocusIn(event) {
  const field = /** @type {HTMLElement} */ (event.target);
  if (!isTextEntry(field) || field.closest('[role="dialog"], [data-top-bar]')) return;
  // The browser's own scroll comes after this event.
  requestAnimationFrame(() => {
    if (document.activeElement !== field) return;
    const header = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--chrome-top")) || 0;
    if (field.getBoundingClientRect().top < header) field.scrollIntoView({ block: "nearest", behavior: "instant" });
  });
}

export default function FocusedFieldInView() {
  useEffect(() => {
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);
  return null;
}
