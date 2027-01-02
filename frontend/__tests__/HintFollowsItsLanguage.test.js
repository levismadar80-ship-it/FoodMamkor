/**
 * MEH-4467 (30/12/2026): a Hebrew hint in a field typed left to right (email,
 * phone, number) sat on the left. It was moved by hand in one field
 * (22/11/2026) and stayed wrong in the others, «איפוס סיסמה» among them. One
 * rule in app/globals.css now lays every hint out by its own language; these
 * tests hold the rule and what would silently undo it. The drawn side is
 * checked in a browser: e2e/flows/39-en-locale-direction.spec.ts.
 *
 * Blind spots: a class built at run time, and Firefox, which ignores the rule
 * and keeps the old side.
 */
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import he from "@/messages/he.json";

const FILES = ["app", "components"].flatMap((dir) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((f) => /\.(?:js|jsx|tsx)$/.test(f))
    .map((f) => `${dir}/${f}`),
);

/** @param {any} node @param {string} path @returns {[string, string][]} */
const strings = (node, path = "") =>
  typeof node === "string"
    ? [[path.slice(1), node]]
    : Object.entries(node).flatMap(([key, value]) => strings(value, `${path}.${key}`));

/** The text without its isolated parts. @param {string} text */
const outsideIsolates = (text) =>
  text.split(/[\u2066-\u2068]/).map((part, i) => (i ? part.slice(part.indexOf("\u2069") + 1) : part)).join("");
/** The browser takes the side from the first letter outside an isolate; without one it is left. @param {string} text */
const losesItsSide = (text) => /[א-ת]/.test(text) && !/[A-Za-zא-ת\u200f]/.test(outsideIsolates(text));

/** Field tags with a constant dir="ltr"/"auto" whose own text sits at `text-end`. @param {string} source */
const endAlignedLtr = (source) =>
  source.split(/<(?=(?:input|textarea|Input|EmailField|PhoneField|Textarea)\b)/).slice(1).map((rest) => rest.split("/>")[0]).filter(
    (tag) => /\bdir="(?:ltr|auto)"/.test(tag) && /(?<![\w:-])text-end\b/.test(tag) && /placeholder=\{/.test(tag),
  );

describe("a hint sits on the side its own language starts from", () => {
  it("the rule is in globals.css, for both kinds of field", () => {
    const css = readFileSync("app/globals.css", "utf8");
    expect(css).toMatch(/:is\(input, textarea\):is\(\[dir="ltr"\], \[dir="auto"\]\)::placeholder \{ unicode-bidi: plaintext; \}/);
  });

  it("no field moves its hint by hand", () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(FILES.filter((f) => /placeholder:text-(?:start|end|left|right|center)\b/.test(readFileSync(f, "utf8")))).toEqual([]);
  });

  it("no left-to-right field aligns a translated hint by `text-end`", () => {
    expect(FILES.filter((f) => endAlignedLtr(readFileSync(f, "utf8")).length)).toEqual([]);
    expect(endAlignedLtr('<Input dir="ltr" onChange={(e) => set({ a: 1 })} className="text-end" placeholder={t("x")} />')).toHaveLength(1);
  });

  it("every Hebrew hint has a letter the browser can read the side from", () => {
    const hints = strings(he).filter(([key]) => /placeholder/.test(key));
    expect(hints.length).toBeGreaterThan(50);
    expect(hints.filter(([, text]) => losesItsSide(text)).map(([key]) => key)).toEqual([]);
    expect(losesItsSide("\u2067למשל: 45\u2069")).toBe(true);
    expect(losesItsSide("050 או מייל")).toBe(false);
  });
});
