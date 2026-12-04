/**
 * MEH-2109 — no route `loading.js` under app/[locale]. With a fallback above a
 * page, React sends the finished page as a hidden `S:N` segment behind the
 * loader, and a reader without JavaScript (AI assistants, link previews) gets
 * only the loader. Spec 59 reads the effect on a build; this fails the moment
 * a file comes back, before any build. Reads the tree, not file contents.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "..", "app", "[locale]");

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });
}

describe("no route loading.js under app/[locale]", () => {
  const files = walk(ROOT);

  it("control: the walk sees the route tree", () => {
    expect(files.some((f) => f.endsWith(path.join("[locale]", "layout.js")))).toBe(true);
    expect(files.length).toBeGreaterThan(100);
  });

  it("has no loading.js / loading.jsx", () => {
    const loaders = files.filter((f) => /^loading\.(js|jsx|ts|tsx)$/.test(path.basename(f)));
    expect(loaders.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
});
