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
// A token is what sits between plain spaces, so «50 shekels» joined by a no-break
// space stays one. Latin words next to a number join its box, or «Cabernet 2021»
// would be drawn «2021 Cabernet» in a right-to-left line.
const NUMBER = /((?:[A-Za-z][^ \n\t]*[ \n\t]+)*[^ \n\t]*\d[^ \n\t]*(?:[ \n\t]+[A-Za-z][^ \n\t]*)*)/g;
const HEBREW = /[\u0590-\u05FF]/;

export function keepNumbersWhole(text) {
  if (!text || !HEBREW.test(text)) return text;
  const parts = text.split(NUMBER);
  if (parts.length === 1) return text;
  return parts.map((part, i) => (i % 2 ? createElement("span", { key: i, className: "inline-block" }, part) : part));
}
