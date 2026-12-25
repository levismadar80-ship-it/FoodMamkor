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

// A token is what sits between plain spaces, so a time, a range, a phone or an
// amount joined to its sign by a no-break space stays one. Latin words next to a
// number join its box, or «Cabernet 2021» would be drawn «2021 Cabernet».
const SPACES = /([ \n\t]+)/;
const DIGIT = /\d/;
const LATIN = /^[A-Za-z]/;
const HEBREW = /[\u0590-\u05FF]/;

const box = (text, key) => createElement("span", { key, className: "inline-block" }, text);
const joins = (token) => token !== undefined && (DIGIT.test(token) || LATIN.test(token));

/** @param {string[]} run tokens and the spaces between them @param {number} at */
function drawRun(run, at) {
  const words = run.filter((_, i) => i % 2 === 0);
  if (words.some((w) => LATIN.test(w)) && words.some((w) => DIGIT.test(w))) return [box(run.join(""), at)];
  return run.map((part, i) => (DIGIT.test(part) ? box(part, at + i) : part));
}

export function keepNumbersWhole(text) {
  if (!text || !HEBREW.test(text) || !DIGIT.test(text)) return text;
  const parts = text.split(SPACES); // word, space, word, …
  const out = [];
  for (let start = 0; start < parts.length; ) {
    let end = start;
    while (joins(parts[end]) && joins(parts[end + 2])) end += 2;
    out.push(...drawRun(parts.slice(start, end + 1), start), parts[end + 1] ?? "");
    start = end + 2;
  }
  return out;
}
