import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

// MEH-4467: «Farmerim — פארמרים» stood on the left of its card on the Hebrew
// home page (Sapir 28/12/2026). `dir="auto"` on a block takes the direction of
// the first letter, and `text-align: start` follows it, so a name that starts
// in English moves to the other side of the page than its neighbours. A <bdi>
// inside the block gives the text its own order and leaves the block's side
// to the page.
//
// Does NOT see: a computed `dir={…}`, a component that passes `dir` down, or
// an inline element (a span) turned into a block by CSS. A field a person
// types in (textarea, input) keeps `dir="auto"`: the text there follows the typing.

const ROOT = path.join(__dirname, "..");
const BLOCK_DIR_AUTO = /<(?:h[1-6]|p|li|div|dt|dd|td|th|figcaption|blockquote|section|article)\b(?:[^>"'`{]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*?\sdir="auto"/g;

const sources = ["app", "components"].flatMap((dir) =>
  fs.readdirSync(path.join(ROOT, dir), { recursive: true })
    .map((file) => path.join(dir, String(file)))
    .filter((file) => /\.(?:jsx?|tsx?)$/.test(file)));

const hits = (code) => code.match(BLOCK_DIR_AUTO) ?? [];

describe("a block of text starts at the page's side", () => {
  it("finds the wrong shape, and lets the right ones pass", () => {
    expect(hits('<h3 className="a" dir="auto">')).toHaveLength(1);
    expect(hits("<li\n  key={line}\n  onClick={() => { go(1); }}\n  dir=\"auto\">")).toHaveLength(1);
    expect(hits("<h3><bdi>{name}</bdi></h3>")).toHaveLength(0);
    expect(hits('<p>{t("ours")}: <span dir="auto">{x}</span></p>')).toHaveLength(0);
    expect(hits('<textarea dir="auto" />')).toHaveLength(0);
  });

  it("no block in app/ or components/ carries dir=\"auto\"", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((file) => hits(fs.readFileSync(path.join(ROOT, file), "utf8")).length > 0)).toEqual([]);
  });
});
