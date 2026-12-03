/**
 * MEH-4161 — no backdrop blur in the site's chrome.
 *
 * On iOS Safari a backdrop-filter inside a sticky or fixed element glitches:
 * the element's content vanishes for a few frames while the blur keeps
 * painting (WebKit bug 298709; Sapir's iPhone video, 03/12). Every blur the
 * app had sat in sticky/fixed chrome (the header pill, the bottom nav pill,
 * the dashboard tab bars), so all of them are solid now, like Airbnb's bars.
 *
 * Source-text by necessity: jsdom computes no backdrop-filter and Tailwind
 * classes are not compiled in vitest, so nothing renders the blur to assert.
 * Corpus control: the walk must read globals.css and at least 50 components,
 * so a mis-rooted walk cannot pass as clean.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|ts|tsx|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

// Comments may name the old classes (history notes); only code counts.
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("MEH-4161 — no backdrop blur in app/ or components/", () => {
  it("no backdrop-blur class and no backdrop-filter declaration", () => {
    const files = ["app", "components"].flatMap((d) => walk(path.join(ROOT, d)));
    expect(files.some((f) => f.endsWith(path.join("app", "globals.css")))).toBe(true);
    expect(files.length).toBeGreaterThanOrEqual(50);
    const offenders = files
      .filter((f) => /\bbackdrop-blur|backdrop-filter\s*:\s*(?!none)/.test(stripComments(fs.readFileSync(f, "utf8"))))
      .map((f) => path.relative(ROOT, f));
    expect(offenders).toEqual([]);
  });
});
