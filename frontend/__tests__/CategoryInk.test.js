/**
 * A category glyph has its own colour by day and a readable one of the same
 * hue at night (docs/DESIGN.md «Contrast targets»: icons 3.5:1).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import themeColors from "../theme-colors.js";
import { catInk } from "@/lib/category-ink";
import { CATEGORY_GROUP_STYLES, DEFAULT_CATEGORY_STYLE } from "@/lib/category-registry";
import { CATEGORY_CHIPS } from "@/lib/map-chips";

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const colours = [
  ...[...Object.values(CATEGORY_GROUP_STYLES), DEFAULT_CATEGORY_STYLE].map((s) => s.textColor ?? s.color),
  ...CATEGORY_CHIPS.map((c) => c.iconColor).filter(Boolean),
];

describe("category glyph colours", () => {
  it("every colour in use has a night value, 3.5:1 or more on each night ground", () => {
    const night = themeColors.themeColorValues("dark").fill;
    expect(colours.length).toBeGreaterThan(8);
    for (const c of colours) {
      const style = catInk(c);
      expect(style.color).toBe(c);
      expect(style["--cat-ink-night"], c).not.toBe(c);
      for (const g of ["background", "background-alt", "surface", "surface-card", "surface-floating"])
        expect(ratio(style["--cat-ink-night"], night[g]), `${c} on ${g}`).toBeGreaterThanOrEqual(3.5);
    }
  });

  it("a colour it does not know stays as it is, and none gives no style", () => {
    expect(catInk("#123456")).toEqual({ color: "#123456", "--cat-ink-night": "#123456" });
    expect(catInk(undefined)).toBeUndefined();
  });

  it("the stylesheet reads the variable the style sets, in both night modes", () => {
    const css = fs.readFileSync(path.resolve(__dirname, "../app/globals.css"), "utf8");
    expect(css.match(/\.cat-ink \{\s*color: var\(--cat-ink-night\) !important;/g)).toHaveLength(2);
  });
});
