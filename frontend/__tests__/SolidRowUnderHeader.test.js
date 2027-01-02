/**
 * A solid row that sticks right under the header on a phone says so with
 * `data-solid-under-header`, so the header above it is solid too.
 *
 * WHAT IT CATCHES. The dashboard tabs were left out of the rule in globals.css,
 * and a title scrolling away stood half seen behind the search field (30/12).
 * A new row of this kind without the attribute fails here.
 *
 * From md up (MEH-4821): the bar had a line the phone lost on 28/12, drawn
 * between it and the categories, and the categories' flat colour ended inside
 * the page. A row stuck under the header at md names its edge here too.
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

describe("the same edge from md up", () => {
  const EDGE = /floating-fade-under-md|data-solid-under-header/;

  /** String literals that stick solid right under the header at md. */
  function rowsFromMd(source) {
    return source.split("\n").filter((line) =>
      /(?<!max-md:)(?<!\[)\bsticky (?:md:)?top-\[(?:calc\()?var\(--chrome-top,82px\)(?:\]|-)/.test(line) &&
      /(?<!max-md:)\bbg-background\b/.test(line));
  }

  it("every solid row under the header spans the screen, or has its own line", () => {
    const found = files.flatMap((f) => rowsFromMd(readFileSync(f, "utf8")).map((line) => ({ f, line })));
    expect(found.length).toBeGreaterThanOrEqual(5);
    // DashboardLayoutClient's second row carries the attribute on the line above.
    const bare = found.filter(({ line }) => !EDGE.test(line) && !/border-b border-border/.test(line));
    expect(bare.map(({ f }) => f)).toEqual([]);
    expect(readFileSync("app/[locale]/home/HomeProducersGrid.jsx", "utf8")).toMatch(/floating-fade-under-md absolute/);
  });

  it("draws the fade in globals.css, and the header has no line", () => {
    expect(css).toMatch(/\.header-edge-fade::before/);
    // The bar's real height from md, before Header.jsx measures it: 82 left a 9px gap.
    expect(css).toMatch(/min-width: 768px\) \{\s*:root \{\s*--chrome-top: 73px;/);
    expect(readFileSync("app/[locale]/map/MapClient.jsx", "utf8")).toContain("DESKTOP_HEADER_OFFSET_PX = 73;");
    // Never over a row stuck below it: those are z-10 and up, later in the page.
    expect(readFileSync("components/Header.jsx", "utf8")).toMatch(/header-edge-fade [^"]*\bz-10\b/);
    expect(css).toMatch(/\.floating-fade-under-md \{\s*border-image:/);
    expect(readFileSync("components/Header.jsx", "utf8")).toContain('"md:bg-background border-transparent md:py-3"');
  });
});
