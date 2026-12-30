/* eslint-disable testing-library/no-node-access, testing-library/no-manual-cleanup -- this measures the rendered DOM, no query fits; and it throws in afterEach, before the library's own cleanup */
/**
 * Module:   repeated-lines
 * Purpose:  Fails a test that leaves the same sentence on screen three times or
 *           more. What is true for every row is written once, above the list
 *           (docs/COPY_STYLE.md §7).
 * Why here: flows/68-repeated-copy.spec.ts reads pages as they open, so a list
 *           behind a button was never read, and it skips a sentence with a
 *           placeholder. «הסימון אומר: …» stood under every product of the diet
 *           suggestions, and both gaps hid it (Sapir, 30/12/2026).
 * Touches:  reads document.body after each test; changes nothing.
 * Does NOT: count buttons, links, labels, headings, options, errors, a line
 *           with a number, words that are not in he.json, a line under
 *           MIN_WORDS words, a field's own name and line (aria-labelledby,
 *           aria-describedby: «צריך למלא את השדה הזה» under each empty field is
 *           how a form reads), or the sentences in KNOWN.
 *           Does NOT see a test file whose own afterEach calls cleanup() (that
 *           runs first), a state no test leaves on screen, or the same thing
 *           said in other words.
 * Related:  __tests__/setup.js (installs it), __tests__/RepeatedLines.test.jsx,
 *           __tests__/helpers/window-words.js (too many words in one window)
 * History:  Refs MEH-4237 (creation, 30/12/2026)
 */
import fs from "node:fs";
import path from "node:path";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

const NOT_A_SENTENCE =
  "a,button,label,legend,h1,h2,h3,h4,h5,h6,nav,option,select,textarea,input,th,script,style," +
  "[role=alert],[role=log],[role=tooltip],[role=switch],[role=tab],[role=radio],[aria-hidden=true],[hidden]";
export const MIN_WORDS = 5;
export const MAX_TIMES = 3;

/** Repeats that were here first, by he.json key. Only shrinks: a key leaves when
 * its sentence is said once, and a new sentence never gets in. */
export const KNOWN = [
  "admin.videos.check_owner", // the checklist beside each video an admin approves
  "admin.videos.check_people",
  "dashboard.producer.faq.stale", // under each answer the owner has not gone over
  "search.cities_autocomplete.paste_hint", // under the cities of each delivery zone
];

/** Our own sentences, with a gap where a value goes in. What a business or a
 * customer wrote is not ours to shorten, so it is never reported.
 * @type {RegExp[] | undefined} */
let ours;
function ourSentences() {
  if (ours) return ours;
  const found = new Set();
  const walk = (node, key) => {
    if (typeof node !== "string") return Object.entries(node).forEach(([name, value]) => walk(value, key ? `${key}.${name}` : name));
    if (KNOWN.includes(key)) return;
    // A plural holds braces inside braces; its sentences all carry a number, and those are skipped below.
    const fixed = node.replace(/\{\w+\}|<\/?\w+>/g, "\u0000").replace(/\s+/g, " ").trim();
    if (/[{}]/.test(fixed) || (fixed.match(/[א-ת]{2,}/g) ?? []).length < 2) return;
    found.add(fixed.split("\u0000").map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*"));
  };
  // Read only when something repeats, so the other test files do not pay for it.
  walk(JSON.parse(fs.readFileSync(path.resolve("messages/he.json"), "utf8")), "");
  ours = [...found].map((source) => new RegExp(`^${source}$`));
  return ours;
}

/** Sentences shown MAX_TIMES or more, most repeated first.
 * @param {ParentNode} root */
export function repeatedLines(root) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  /** @type {Element[]} */
  const counted = [];
  const ofAField = new Set(["aria-labelledby", "aria-describedby", "aria-errormessage"].flatMap((name) =>
    [...root.querySelectorAll(`[${name}]`)].flatMap((field) => (field.getAttribute(name) ?? "").split(/\s+/))));
  for (const el of root.querySelectorAll("p,span,div,li,dd,td,small")) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1)) continue;
    if (el.closest(NOT_A_SENTENCE) || counted.at(-1)?.contains(el)) continue;
    counted.push(el);
    if (el.id && ofAField.has(el.id)) continue;
    const text = el.textContent.replace(/\s+/g, " ").trim();
    if (text.split(" ").length >= MIN_WORDS) seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  // A line with a number is that row's own fact («הזמנה אחת, 1,200 ₪»), the same only in test data.
  return [...seen]
    .filter(([text, times]) => times >= MAX_TIMES && !/\d/.test(text) && ourSentences().some((s) => s.test(text)))
    .map(([text, times]) => ({ text, times }))
    .sort((a, b) => b.times - a.times);
}

export function installRepeatedLines() {
  afterEach(() => {
    if (typeof document === "undefined") return; // a node-environment test file
    const found = repeatedLines(document.body);
    if (!found.length) return;
    // A throw here skips the library's own cleanup, and every later test in the
    // file would fail on what this one left behind.
    cleanup();
    throw new Error(
      ["The same sentence is on screen three times or more. Say it once, above the list (docs/COPY_STYLE.md §7):",
        ...found.map(({ text, times }) => `  ${times}×  ${text}`)].join("\n"),
    );
  });
}
