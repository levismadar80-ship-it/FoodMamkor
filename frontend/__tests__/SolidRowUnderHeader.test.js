/**
 * A solid row that sticks right under the header on a phone says so with
 * `data-solid-under-header`, so the header above it is solid too.
 *
 * WHAT IT CATCHES. The dashboard tabs were left out of the rule in globals.css,
 * and a title scrolling away stood half seen behind the search field (30/12).
 * A new row of this kind without the attribute fails here.
 *
 * NOT COVERED: how it looks (the PR's screenshots), and a `top` set in `style`
 * or built outside the className string (SectionAnchorNav is named by hand).
 */
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const files = globSync("{app,components}/**/*.{js,jsx}", { cwd: process.cwd() });
const css = readFileSync("app/globals.css", "utf8");

/** Opening tags whose className sticks at the header's bottom edge, solid, on a phone. */
function solidRows(source) {
  const rows = [...source.matchAll(/<(?:div|nav)\b[^<]*?className="([^"]*)"/g)];
  return rows.filter(([, cls]) => {
    const has = (re) => cls.split(/\s+/).some((c) => re.test(c));
    // A row under another row (the header plus something) is not right under the header.
    return has(/^sticky$/) && has(/^top-\[(calc\()?var\(--chrome-top,82px\)(\]|-)/) && has(/^bg-background$/);
  });
}

describe("a solid row under the phone's floating header", () => {
  it("carries data-solid-under-header", () => {
    const found = files.flatMap((f) => solidRows(readFileSync(f, "utf8")).map(([tag]) => ({ f, tag })));
    expect(found.length).toBeGreaterThanOrEqual(2);
    expect(found.filter(({ tag }) => !tag.includes("data-solid-under-header")).map(({ f }) => f)).toEqual([]);
    expect(readFileSync("components/SectionAnchorNav.jsx", "utf8")).toContain("data-solid-under-header");
  });

  it("turns the header's fade off in globals.css", () => {
    expect(css).toMatch(/body:not\(:has\(\[data-solid-under-header\]:not\([^{]*\.floating-fade-top/);
  });
});
