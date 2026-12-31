/**
 * The quiet button is beige with no edge (Sapir 29/12/2026), so its fill is all
 * that shows it is a button. This test keeps the fill apart from the ground it
 * stands on, by day and at night, and keeps the green outline from coming back.
 *
 * Blind spots: a ground drawn by another class (a photo, `md:bg-…`, a tint);
 * `.bg-…/60`; a green outline spelled in parts over two strings,
 * or written inside a `${…}` (there it is mostly a chip that is on).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { buttonLook } from "@/components/ui/button-look";
import themeColors from "../theme-colors";

const ROOT = path.resolve(__dirname, "..");
const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** The token a `--quiet-on-…` variable takes from the block of `selector`. */
function tokenOf(selector, name) {
  const at = css.indexOf(`${selector} {\n  --quiet-on-`);
  expect(at, `${selector} sets the quiet fill`).toBeGreaterThan(-1);
  const block = css.slice(at, css.indexOf("}", at));
  const own = block.match(new RegExp(`--quiet-on-${name}: rgb\\(var\\(--color-([a-z-]+)\\)\\)`));
  return own ? own[1] : tokenOf(":root", name); // the night block names only what differs
}

const GROUNDS = { light: ["background", "surface", "surface-card", "surface-floating"], beige: ["background-alt"] };
const THEMES = [["light", ":root"], ["dark", ':root[data-theme="dark"]']];

describe("the quiet button's fill", () => {
  it("every ground class picks its fill", () => {
    expect(css).toMatch(/\.bg-background-alt \{\s*--quiet-fill: var\(--quiet-on-beige\);/);
    const end = css.indexOf(" {\n  --quiet-fill: var(--quiet-on-light);\n}\n.quiet-fill");
    expect(end, "the light grounds' rule").toBeGreaterThan(-1);
    const reset = `${css.slice(css.lastIndexOf("}", end), end)} `;
    for (const ground of GROUNDS.light) expect(reset).toMatch(new RegExp(`\\.bg-${ground}[,\\s]`));
  });

  it.each(THEMES)("%s: stands apart from every ground, and its words are readable", (mode, selector) => {
    const { fill, ink } = themeColors.themeColorValues(mode);
    for (const [kind, grounds] of Object.entries(GROUNDS)) {
      const button = fill[tokenOf(selector, kind)];
      expect(contrast(button, ink.text), `${mode} words on ${button}`).toBeGreaterThan(7);
      // Not a WCAG floor: the words carry the button. 1.2 is the weakest night pair; on cream the
      // first beige stood at 1.19 and looked faded (Sapir 30/12/2026).
      for (const ground of grounds) expect(contrast(button, fill[ground]), `${mode} ${button} on ${ground}`).toBeGreaterThan(kind === "light" && mode === "light" ? 1.4 : 1.2);
    }
  });

  it("a phone that follows the device takes the night values too", () => {
    const pick = (selector) => css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{\\s*((?:--quiet-on-[^;]+;\\s*){1})`))[1].replace(/\s+/g, " ");
    expect(pick(':root[data-theme="system"]')).toBe(pick(':root[data-theme="dark"]'));
  });

  it("the shared button wears it, with no drawn edge", () => {
    const classes = buttonLook("outlined").split(" ");
    expect(classes).toEqual(expect.arrayContaining(["quiet-fill", "text-text", "border-transparent"]));
    expect(classes.filter((c) => /^bg-/.test(c))).toEqual([]); // a fill of its own would win over the ground's
  });
});

/** A pill the height of a button, green edge and green words, in any one string. */
export function greenOutlinePill(text) {
  const tokens = text.split(/\s+/);
  const has = (re) => tokens.some((token) => re.test(token));
  return (
    tokens.some((token) => /^border-(?:action-)?primary$/.test(token.split("/")[0])) && // «/20» or not
    has(/^text-(?:action-)?primary(?:-dark)?$/) &&
    has(/^rounded-full$/) &&
    has(/^(?:min-h-|py-3$)/) &&
    !has(/^bg-(?:action-)?primary/)
  );
}

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return files(full);
    return /\.(jsx|js)$/.test(e.name) ? [full] : [];
  });
}

describe("no button draws a green outline by hand", () => {
  it("self-test", () => {
    expect(greenOutlinePill("min-h-touch rounded-full border border-primary text-primary")).toBe(true);
    expect(greenOutlinePill("py-3 rounded-full border border-primary/20 text-primary")).toBe(true);
    expect(greenOutlinePill("min-h-touch rounded-full border border-border text-text hover:border-primary hover:text-primary")).toBe(false);
    expect(greenOutlinePill("px-2 rounded-full border border-primary text-primary")).toBe(false); // a badge
    expect(greenOutlinePill("min-h-touch rounded-full border border-primary/20 bg-primary/5 text-primary-dark")).toBe(false); // ShowMore
  });

  it("app, components and lib", () => {
    const all = ["app", "components", "lib"].flatMap((d) => files(path.join(ROOT, d)));
    expect(all.length, "corpus control").toBeGreaterThan(200);
    const found = all.flatMap((file) => {
      const strings = fs.readFileSync(file, "utf8").match(/"[^"\n]*"|`[^`]*`/g) ?? [];
      return strings.filter((s) => greenOutlinePill(s.slice(1, -1).replace(/\$\{[^}]*\}/g, " "))).map(() => path.relative(ROOT, file));
    });
    expect(found, 'use <Button variant="outlined"> or buttonLook("outlined")').toEqual([]);
  });
});
