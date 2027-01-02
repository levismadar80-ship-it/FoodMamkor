/**
 * One look for an underlined link (MEH-4821, Sapir 1/1/2027): the line, its
 * distance and its colour live in `.text-link` in app/globals.css. Before,
 * the same line sat at four distances from the word.
 * Blind spot: a class name put together at run time.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { sourceFiles } from "./_field-owner";

const HAND_DRAWN = /\b(?:underline-offset-|decoration-(?:\[|\d|primary|current|from-font))/;

describe("the underline of a text link", () => {
  it("is drawn only by .text-link", () => {
    const own = sourceFiles().filter(({ src }) => HAND_DRAWN.test(src)).map(({ file }) => file);
    expect(own, "use className=\"text-link\" (DESIGN.md \"Link treatment\")").toEqual([]);
  });
  it("exists in globals.css", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css).toMatch(/\.text-link\s*\{/);
  });
  it("sees a hand-drawn one", () => {
    expect(HAND_DRAWN.test('className="underline underline-offset-4"')).toBe(true);
    expect(HAND_DRAWN.test('className="hover:underline"')).toBe(false);
  });
});
