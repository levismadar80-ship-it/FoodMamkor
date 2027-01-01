/**
 * docs/DESIGN.md «Interactive sizing minimums»: a control is at least 32px high
 * from 768px up. Four fold rows once dropped all their padding there and came out
 * 16 to 28px high. A row that removes its phone padding from md up fails here.
 *
 * Reads the class strings: jsdom has no layout, and the rows live on four pages.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const files = ["app", "components"].flatMap((dir) =>
  readdirSync(join(ROOT, dir), { recursive: true })
    .filter((f) => /\.(jsx|js|tsx)$/.test(f))
    .map((f) => join(dir, f)),
);
const summaries = files.flatMap((f) =>
  [...readFileSync(join(ROOT, f), "utf8").matchAll(/(?:<summary\b[^>]*?className=|\bsummary: )"([^"]*)"/g)].map((m) => ({ f, cls: m[1] })),
);

describe("fold rows keep 32px on a computer", () => {
  it("finds the fold rows", () => {
    // 1/1/2027: the rows moved into ui/DisclosureRow, one class string per look.
    expect(summaries.filter(({ f }) => f.endsWith("DisclosureRow.jsx")).length).toBeGreaterThan(4);
    expect(summaries.length).toBeGreaterThan(12);
  });

  it("no fold row drops its vertical padding from md up", () => {
    expect(summaries.filter(({ cls }) => /\bmd:p?y-0\b|\bmd:p-0\b/.test(cls)).map(({ f }) => f)).toEqual([]);
  });
});
