/**
 * MEH-4821 (Sapir 02/01/2027: no scattered rules left). A design rule lives in
 * one place, and this reads the whole site for a second copy of it. It looks for
 * the VALUE, not for a name somebody would have to know.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const files = ["app", "components", "lib"]
  .flatMap((d) => readdirSync(path.join(ROOT, d), { recursive: true }).map((f) => `${d}/${String(f).split(path.sep).join("/")}`))
  .filter((f) => /\.jsx?$/.test(f) && !/(^|\/)dev\//.test(f) && statSync(path.join(ROOT, f)).isFile());
/** Code only: a comment may name a number. @param {string} source */
const codeOf = (source) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

/** @type {{ rule: string, owner: string[], copy: RegExp, bad: string, good: string }[]} */
const RULES = [
  {
    rule: "the width a screen turns from a phone to a tablet or a computer", owner: ["lib/screen-widths.js", "lib/home-hero-image.js"], // the second copies a compiled class to the letter (HomeHeroPreloadMEH4519.test.js)
    copy: /\((?:min|max)-width: ?(?:639|640|767|768|1023|1024|1279|1280)(?:\.\d+)?px\)(?![^"`]*\d+(?:px|vw))|innerWidth (?:<|>)=? ?\d{3,}/,
    bad: 'useMediaQuery("(min-width: 768px)")', good: 'useMediaQuery(wideFrom("md"))',
  },
  {
    rule: "the size a finger needs (44px)", owner: [],
    copy: /(?<![\w:-])(?:min-h-(?:11|\[44px\])|h-11 w-11|w-11 h-11|size-11)(?![\w.])/,
    bad: 'className="h-11 w-11"', good: 'className="size-touch"',
  },
  {
    rule: "the brand green, seen through", owner: ["lib/color-tokens.js"],
    copy: /rgba?\( ?46, ?104, ?83|rgb\(46 104 83/, bad: '"rgba(46,104,83,0.2)"', good: "seeThrough(COLOR.primary, 0.2)",
  },
  {
    rule: "the corner of a boxed message", owner: ["components/ui/InlineMessage.jsx"],
    copy: /<InlineMessage\b(?:[^>]|=>)*?variant="box"(?:[^>]|=>)*?\brounded-/, bad: '<InlineMessage variant="box" className="rounded-lg p-3">', good: '<InlineMessage variant="box" className="p-3">',
  },
  {
    rule: "the ring, the hover and the disabled look of a text link", owner: [],
    copy: /(["`])(?![^"`\n]*(?:\bbg-|\bborder\b))(?=[^"`\n{}]*\btext-link\b)[^"`\n{}]*(?:focus-ring|focus-visible:ring-(?:2|primary)|hover:text-primary-dark|disabled:opacity-50)(?![^"`\n]*focus-visible:ring-(?!2|primary|offset))[^"`\n{}]*\1/,
    bad: 'className="text-primary text-link focus-ring rounded-sm"', good: 'className="text-primary text-link"',
  },
  {
    rule: "the veil behind a window", owner: ["components/ui/phone-sheet.jsx", "components/ui/Dialog.jsx", "components/ui/Popover.jsx"],
    copy: /bg-black\/40[^"`]*enter-scrim|enter-scrim[^"`]*bg-black\/40/, bad: 'className="fixed inset-0 bg-black/40 enter-scrim"', good: "className={SCRIM}",
  },
];

describe("a design rule has one owner (MEH-4821)", () => {
  it.each(RULES)("$rule", ({ owner, copy, bad, good }) => {
    expect(copy.test(bad), "the check sees a copy").toBe(true);
    expect(copy.test(good), "and not the shared one").toBe(false);
    const found = files.filter((f) => !owner.includes(f) && copy.test(codeOf(readFileSync(path.join(ROOT, f), "utf8"))));
    expect(found, `written by hand; take it from ${owner[0] ?? "the class min-h-touch / size-touch"}`).toEqual([]);
  });

  it("read the whole site", () => expect(files.length).toBeGreaterThan(1800));
});
