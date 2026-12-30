/**
 * MEH-4467 (WCAG 3.1.2): a Hebrew text on the English site carries lang="he",
 * so a screen reader reads it with a Hebrew voice. Where it is cut to a few
 * lines (line-clamp) the rule in globals.css leaves it out, so its words sit in
 * a <bdi>: without it the full stop and the brackets of a Hebrew text land at
 * the wrong end on /en.
 */
import fs from "node:fs";
import path from "node:path";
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

describe("a text cut to a few lines keeps its own direction", () => {
  const root = path.resolve(__dirname, "..");
  /** What stands first inside every tag that is cut to lines and marked by hebrewLang (its tag is one line). @param {string} source */
  const clampedStarts = (source) => {
    const lines = source.split("\n").map((line) => line.trim()).filter((line) => !line.startsWith("{/*"));
    return lines.flatMap((line, i) => {
      if (!/line-clamp-\d/.test(line) || !line.includes("lang={hebrewLang(")) return [];
      return [line.split("lang={hebrewLang(")[1].split(")}>")[1] || lines[i + 1]];
    });
  };
  const found = ["app", "components"].flatMap((dir) =>
    /** @type {string[]} */ (fs.readdirSync(path.join(root, dir), { recursive: true }))
      .filter((f) => /\.jsx?$/.test(f))
      .flatMap((f) => clampedStarts(fs.readFileSync(path.join(root, dir, f), "utf8")).map((first) => ({ file: `${dir}/${f}`, first }))));

  it("finds the texts it guards", () => expect(found.length).toBeGreaterThan(8));

  it("puts the words in a <bdi>", () => {
    expect(found.filter((hit) => !hit.first.startsWith("<bdi>")).map((hit) => `${hit.file}: ${hit.first}`)).toEqual([]);
  });
});
