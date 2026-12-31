/**
 * A check that asks «does the page scroll sideways» measures against the
 * screen (documentElement.clientWidth), never against window.innerWidth.
 *
 * Why: a phone browser zooms out to fit a page that is too wide, and
 * innerWidth grows with it. So «scrollWidth - innerWidth» is 0 on a phone for
 * every page there is. Found on 24/12/2026 in one spec (a page 214px too wide
 * passed), and on 29/12 in seven more places, the shared screen check among
 * them: none of them could fail on the phone project.
 *
 * The same holds for a box: «is it past the edge» against innerWidth says no
 * to everything on a page that is too wide.
 *
 * Does NOT see: a width that travels through a function or another file.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..", "..");

const EDGE = /scrollWidth|\.(left|right)\b|clientX/;
const isCode = (line) => !/^\s*(\/\/|\*)/.test(line);

/**
 * Lines that hold the page's width, or a box's edge, against innerWidth: on one
 * line, or through a variable that was given innerWidth above. Pure.
 */
export function againstInnerWidth(source) {
  const names = [...source.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*(?:window\.)?innerWidth\b/g)].map((m) => m[1]);
  const wide = new RegExp(`\\b(?:${["innerWidth", ...names].join("|")})\\b`);
  return source.split("\n").filter((line) => isCode(line) && EDGE.test(line) && wide.test(line));
}

describe("the width a page is measured against", () => {
  it("control: the wrong comparison is seen, the right one and a comment are not", () => {
    expect(againstInnerWidth("const over = document.documentElement.scrollWidth - innerWidth;")).toHaveLength(1);
    expect(againstInnerWidth("fits: window.innerWidth + 1 >= root.scrollWidth,")).toHaveLength(1);
    expect(againstInnerWidth("const W = innerWidth;\nconst H = 1;\nconst out = document.body.scrollWidth > W;")).toEqual(["const out = document.body.scrollWidth > W;"]);
    expect(againstInnerWidth("if (box.right > window.innerWidth) return;")).toHaveLength(1);
    expect(againstInnerWidth("const over = root.scrollWidth - root.clientWidth;\n// scrollWidth - innerWidth says 0")).toEqual([]);
  });

  it("no browser check uses it", () => {
    const found = [];
    for (const dir of ["frontend/e2e", "scripts"]) {
      for (const f of fs.readdirSync(path.join(ROOT, dir), { recursive: true }).map(String)) {
        if (!/\.(ts|js|mjs|py)$/.test(f) || f.includes("node_modules")) continue;
        found.push(...againstInnerWidth(fs.readFileSync(path.join(ROOT, dir, f), "utf8")).map((line) => `${dir}/${f}: ${line.trim()}`));
      }
    }
    expect(found).toEqual([]);
  });
});
