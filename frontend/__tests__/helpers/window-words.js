/* eslint-disable testing-library/no-node-access, testing-library/no-manual-cleanup -- this measures a rendered window's DOM, no query fits; and it throws in afterEach, before the library's own cleanup */
/**
 * Module:   window-words
 * Purpose:  Fails a test that leaves a window (role=dialog) open with more
 *           explaining words than a person reads. help-length-guard counts one
 *           string at a time, so several short lines in one window passed it
 *           (the order sheet, 27/12/2026).
 * Touches:  reads document.body after each test; changes nothing.
 * Does NOT: count buttons, labels, headings, fields, an error (role=alert), a
 *           conversation (role=log: the answers are what she came to read), or
 *           what sits behind a line she opens herself («פרטי המוכר»), open or
 *           closed: that is where the rest of the text belongs.
 *           Does NOT see a window in a test file whose own afterEach calls
 *           cleanup() (that runs first, and the library does it anyway: leave
 *           it out), a window that no test opens, or a full page
 *           (scripts/qa/text-sweep.mjs reads those).
 * Related:  __tests__/setup.js (installs it), __tests__/WindowWords.test.jsx,
 *           scripts/checks/lib/help_length.py, docs/COPY_STYLE.md §9
 * History:  Refs MEH-4237 (creation, 27/12/2026)
 */
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

const NOT_EXPLAINING =
  "a,button,label,h1,h2,h3,h4,nav,option,select,textarea,input,table,script,style," +
  "[data-testid=product-sheet-description]," + // the owner's own words, not ours to cut
  "[role=tooltip],[role=switch],[role=tab],[role=radio],[role=alert],[role=log],[aria-hidden=true],[hidden]";
const MIN_WORDS = 4;

/** The lines of text a window shows to explain something, longest first.
 * @param {Element} dialog */
export function explainingLines(dialog) {
  /** @type {{ el: Element, text: string, words: number }[]} */
  const lines = [];
  const behindALine = [...dialog.querySelectorAll("[aria-expanded][aria-controls]")]
    .map((opener) => dialog.ownerDocument.getElementById(opener.getAttribute("aria-controls") ?? ""))
    .filter(Boolean);
  for (const el of dialog.querySelectorAll("p,span,div,li,dd,small")) {
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
    const skipped = el.closest(NOT_EXPLAINING);
    // Only what is inside the window: a page hidden behind it does not count it out.
    if (!own || (skipped && skipped !== dialog && dialog.contains(skipped)) || lines.some((l) => l.el.contains(el))) continue;
    if (el.closest("details") && !el.closest("summary")) continue;
    if (behindALine.some((panel) => panel.contains(el))) continue;
    const text = el.textContent.replace(/\s+/g, " ").trim();
    const words = text.split(" ").length;
    if (words >= MIN_WORDS) lines.push({ el, text, words });
  }
  return lines.map(({ text, words }) => ({ text, words })).sort((a, b) => b.words - a.words);
}

/** Explaining words one open window may hold. Measured over every window the
 * suite opens (27/12/2026): all but the two below were under it. */
export const WINDOW_BUDGET = 50;

/** Windows over the budget, by data-testid. Only shrinks: a line leaves when
 * its window is cut, and a new window never gets one. */
export const OVER_BUDGET = {
  // What the law asks to say before an order (price, cancelling, returns,
  // privacy, who the seller is) is most of it. The most it shows: a delivery with
  // a list of cities, or a full time with the reminder offer.
  "order-sheet": 104,
  "registration-sheet": 53,
};

/** The message for a window that says too much, or null.
 * @param {Element} dialog */
export function tooManyWords(dialog) {
  const id = dialog.getAttribute("data-testid") ?? "";
  const budget = OVER_BUDGET[id] ?? WINDOW_BUDGET;
  const lines = explainingLines(dialog);
  const total = lines.reduce((sum, l) => sum + l.words, 0);
  if (total <= budget) return null;
  return [
    `The window "${id || dialog.getAttribute("aria-label") || "no name"}" shows ${total} explaining words; the limit is ${budget}.`,
    "Cut lines, or put what is not needed to decide behind a \"פרטים\" line (docs/COPY_STYLE.md §9). Longest first:",
    ...lines.map((l) => `  ${l.words}  ${l.text}`),
  ].join("\n");
}

export function installWindowWords() {
  afterEach(() => {
    if (typeof document === "undefined") return; // a node-environment test file
    const over = [...document.querySelectorAll("[role=dialog]")].map(tooManyWords).filter(Boolean);
    if (!over.length) return;
    // A throw here skips the library's own cleanup, and every later test in the
    // file would fail on what this one left behind.
    cleanup();
    throw new Error(over.join("\n\n"));
  });
}
