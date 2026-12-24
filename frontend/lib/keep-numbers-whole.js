// @ts-check
/**
 * Module:   keep-numbers-whole
 * Purpose:  A shortened Hebrew line never shows half a number. The ellipsis of
 *           a clamped right-to-left line lands on the left end of a
 *           left-to-right run, so «ל-18:30» was drawn «ל-8:30…» (24/12/2026,
 *           the event row). Each number is drawn as one box, which the
 *           ellipsis drops whole.
 * Does NOT: shorten text; the line clamp does that.
 * Related:  components/EventEntryRow.jsx (the row it was seen on).
 * History:  MEH-4467 (creation).
 */
import { createElement } from "react";

// A time, date, price, range or phone, with a sign written against it.
const NUMBER = /(\+?\d+(?:[.,:/\-–]\d+)*[%₪+]?)/g;

/**
 * @param {string | null | undefined} text
 * @returns {import("react").ReactNode}
 */
export function keepNumbersWhole(text) {
  if (!text) return text;
  // split() with one group puts the numbers at the odd places.
  const parts = text.split(NUMBER);
  if (parts.length === 1) return text;
  return parts.map((part, i) => (i % 2 ? createElement("span", { key: i, className: "inline-block" }, part) : part));
}
