/**
 * MEH-4467 (WCAG 3.1.2): a Hebrew text on the English site carries lang="he",
 * so a screen reader reads it with a Hebrew voice.
 */
import { describe, it, expect } from "vitest";
import { hebrewLang } from "@/lib/hebrew-lang";

describe("hebrewLang", () => {
  it.each([
    ["לחמי מחמצת", "he"],
    ["Bread by לחם ושות'", "he"],
    ["Bread & Baking", undefined],
    ["", undefined],
    [null, undefined],
    [undefined, undefined],
  ])("%s → %s", (text, lang) => {
    expect(hebrewLang(text)).toBe(lang);
  });
});
