// Source-text guard (nothing renders a class list for the whole tree): with
// Rubik, weight 900 reads about twice as dark as Frank Ruhl 900 did, so
// product code tops out at font-bold (Sapir 15/12, MEH-3080). The Hebrew
// logo's Rubik 800 (LogoLockup) is the one heavier text on the site.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import tokens from "../tailwind.tokens.json";

const ROOTS = ["app", "components", "lib"].map((d) => join(__dirname, "..", d));
const HEAVY = /(?<![\w-])font-(black|extrabold)(?![\w-])/;
const ALLOW = new Set([join("components", "brand", "LogoLockup.jsx")]);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx?|tsx?)$/.test(name)) out.push(p);
  }
  return out;
}

export function heavyFiles(files) {
  return files.filter((f) => !ALLOW.has(f.split(/frontend[\\/]/).pop()) && HEAVY.test(readFileSync(f, "utf8")));
}

describe("font weight ceiling under Rubik", () => {
  it("no product file uses font-black or font-extrabold (logo excepted)", () => {
    const files = ROOTS.flatMap((r) => walk(r));
    expect(files.length).toBeGreaterThan(100);
    expect(heavyFiles(files)).toEqual([]);
  });

  it("headline tokens stop at 700", () => {
    const sizes = tokens.theme.extend.fontSize;
    for (const k of ["headline-display", "headline-lg", "headline-md"]) {
      expect(Number(sizes[k][1].fontWeight)).toBeLessThanOrEqual(700);
    }
  });

  it("every ALLOW file still uses the heavy weight (an entry that no longer does is stale)", () => {
    const stale = [...ALLOW].filter((rel) => { try { return !HEAVY.test(readFileSync(join(__dirname, "..", rel), "utf8")); } catch { return true; } });
    expect(stale, "delete these from ALLOW").toEqual([]);
  });
});
