/** MEH-4467: the monthly list of looks that several screens write by hand. */
import { describe, expect, it } from "vitest";
import { render, repeatedLooks, screenSources } from "../../scripts/qa/repeated-looks.mjs";

const box = (cls) => `<p className="${cls}">x</p>`;
const LABEL = "text-sm font-medium text-text";
const four = (make) => Object.fromEntries(["a", "b", "c", "d"].map((n, i) => [`app/${n}.jsx`, make(i)]));

describe("repeated looks", () => {
  it("sees one look in four files, whatever its place classes and order", () => {
    const orders = [LABEL, `mt-2 ${LABEL}`, "font-medium text-text text-sm mb-1", `text-start ${LABEL}`];
    expect(repeatedLooks(four((i) => box(orders[i])))).toEqual([
      { tag: "p", look: "font-medium text-sm text-text", files: ["app/a.jsx", "app/b.jsx", "app/c.jsx", "app/d.jsx"] },
    ]);
  });
  it("three files are not enough, nor is one file four times", () => {
    const three = four((i) => (i < 3 ? box(LABEL) : ""));
    expect(repeatedLooks(three)).toEqual([]);
    expect(repeatedLooks({ "app/a.jsx": box(LABEL).repeat(4) })).toEqual([]);
  });
  it("two classes are a colour, not a look", () => expect(repeatedLooks(four(() => box("text-sm text-text")))).toEqual([]));
  it("another element is another row", () => {
    const rows = repeatedLooks(four((i) => (i < 2 ? box(LABEL) : box(LABEL).replaceAll("p", "span"))), 2);
    expect(rows).toHaveLength(2);
  });
  it("names a route by its folder", () =>
    expect(render([{ tag: "p", look: "x", files: ["app/help/page.js"] }], 1)).toContain("help/page.js"));
  it("reads the real screens and leaves the shared parts out", () => {
    const names = Object.keys(screenSources());
    expect(names.length).toBeGreaterThan(900);
    expect(names.some((n) => n.startsWith("components/ui/"))).toBe(false);
  });
});
