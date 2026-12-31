// @ts-check
/**
 * Module:   text-entry
 * Purpose:  Says whether a control brings up the phone's keyboard or its picker.
 * Does NOT: look at whether the keyboard is open (lib/use-visual-viewport-box.js).
 * Related:  components/IosViewportPin.jsx, lib/use-visual-viewport-box.js
 */

const NON_TEXT_INPUT_TYPES = new Set([
  "button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit",
]);

/** @param {any} el */
export function isTextEntry(el) {
  if (!el || !el.tagName) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName.toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag !== "input") return false;
  return !NON_TEXT_INPUT_TYPES.has((el.type || "text").toLowerCase());
}
