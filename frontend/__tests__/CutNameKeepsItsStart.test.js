// @ts-check
/**
 * Module:   CutNameKeepsItsStart.test
 * Purpose:  A name or a note a person wrote, cut to one line, starts from its
 *           own first letter in both languages: the line carries
 *           `own-direction` (app/globals.css) or a dir of its own. Without it
 *           a Latin name on the Hebrew site showed «…with walnuts and raisins».
 * Does NOT: see a name that reaches the line under another variable name, or a
 *           sentence of ours with a name inside it (the page's direction is
 *           right there). jsdom has no text layout, so the picture itself was
 *           checked in a browser (MEH-4467).
 * History:  MEH-4467 (creation: 161 screens with very long names).
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const sources = ["app", "components"].flatMap((dir) =>
  /** @type {string[]} */ (fs.readdirSync(path.join(ROOT, dir), { recursive: true }))
    .filter((f) => /\.jsx?$/.test(f))
    .map((f) => path.join(dir, f)));

/** An element cut to one line whose whole text is one name or note. */
// The value is any identifier; NAME_END keeps the names (two simple patterns,
// not one that backtracks).
const CUT = /<(\w+)\b([^<>]*?\btruncate\b[^<>]*?)>\s*\{(?:isolate\()?([\w.]+)\)?(?:\}|\s*\|\|[^}]*\})/g;
const NAME_END = /(?:\.name|\.title|_name|[nN]ote|Name)$/;

/** Lines whose value is a sentence of ours, not a name. */
const OURS = new Set(["components/RegistrationOverlays.jsx note"]);

/** @param {string} text @returns {{ attrs: string, value: string, isolated: boolean }[]} */
const cutNames = (text) =>
  [...text.matchAll(CUT)].filter((m) => NAME_END.test(m[3])).map((m) => ({ attrs: `${m[1]} ${m[2]}`, value: m[3], isolated: m[0].includes("{isolate(") }));

describe("a name cut to one line", () => {
  const found = sources.flatMap((file) =>
    cutNames(fs.readFileSync(path.join(ROOT, file), "utf8")).map((hit) => ({ file, ...hit })));

  it("finds the lines it guards", () => expect(found.length).toBeGreaterThan(15));

  it("starts from its own first letter", () => {
    const wrong = found
      .filter((hit) => !OURS.has(`${hit.file} ${hit.value}`))
      .filter((hit) => !/^bdi |own-direction|\bdir=/.test(hit.attrs) || hit.isolated)
      .map((hit) => `${hit.file}: {${hit.value}} needs \`own-direction\` on its line, and no isolate()`);
    expect(wrong).toEqual([]);
  });

  it("the class takes the direction from the text and the side from the page", () => {
    const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
    const rule = css.match(/\.own-direction \{([^}]*)\}/)?.[1] ?? "";
    expect(rule).toContain("unicode-bidi: plaintext");
    expect(rule).toContain("text-align: match-parent");
  });
});
