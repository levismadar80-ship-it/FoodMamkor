// A left or right arrow that does not flip points backwards on /en: the About
// page's main button did (design review, 24/12).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(import.meta.dirname, "..");
const TAG = /<(?:ArrowLeft|ArrowRight|CaretLeft|CaretRight)\b[^>]*?\/>/gs;

function jsxFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "dev" ? [] : jsxFiles(path);
    return entry.name.endsWith(".jsx") ? [path] : [];
  });
}

describe("directional arrows", () => {
  it("all flip with the reading direction", () => {
    const fixed = ["app", "components"]
      .flatMap((dir) => jsxFiles(join(root, dir)))
      .flatMap((path) =>
        (readFileSync(path, "utf8").match(TAG) ?? [])
          .filter((tag) => !/(?:ltr|rtl):rotate-180/.test(tag))
          .map((tag) => `${path.slice(root.length + 1)}: ${tag}`),
      );
    expect(fixed).toEqual([]);
  });
});
