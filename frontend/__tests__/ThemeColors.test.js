/**
 * MEH-4350 — token colours as CSS variables, and the dark palette they carry.
 *
 * Runs the real modules (theme-colors.js, the Tailwind plugin, the DESIGN.md
 * exporter) and checks what comes out:
 *   1. theme-dark.tokens.json is what docs/DESIGN.md says (sync, like the CI
 *      job that holds tailwind.tokens.json).
 *   2. In light mode every variable carries the token's own hex, so the switch
 *      to variables changed no rendered colour.
 *   3. Tailwind sends fills and inks to the right variables.
 *   4. The dark palette keeps the contrast docs/DESIGN.md promises.
 */
import fs from "node:fs";
import path from "node:path";
import resolveConfig from "tailwindcss/resolveConfig";
import { exportDarkTokens, readMap } from "../scripts/export-dark-tokens.mjs";
import tailwindConfig from "../tailwind.config.js";
import themeColors from "../theme-colors.js";
import tokens from "../tailwind.tokens.json";
import darkTokens from "../theme-dark.tokens.json";

const ROOT = path.resolve(__dirname, "..");
const DESIGN_MD = fs.readFileSync(path.join(ROOT, "../docs/DESIGN.md"), "utf8");
const LIGHT = tokens.theme.extend.colors;

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function pluginOutput() {
  let css;
  themeColors.themeColorVariables({ addBase: (base) => (css = base) });
  return css;
}

describe("theme-dark.tokens.json follows docs/DESIGN.md", () => {
  it("is exactly what the exporter reads from DESIGN.md today", () => {
    expect(exportDarkTokens(DESIGN_MD)).toEqual(darkTokens);
  });

  it("the exporter reads a real map and refuses a malformed line", () => {
    // Control: the maps are not empty, so equality above is not two empties.
    expect(Object.keys(darkTokens.colorsDark).length).toBeGreaterThan(10);
    const broken = DESIGN_MD.replace(
      '  background: "#1A1815"',
      '  background: "dark brown"',
    );
    expect(() => readMap(broken, "colorsDark")).toThrow(/cannot read/);
  });
});

describe("light mode: the variables carry the old hex", () => {
  it("every token's fill and ink variable on :root equals its tailwind.tokens.json value", () => {
    const root = pluginOutput()[":root"];
    const names = Object.keys(LIGHT);
    expect(names.length).toBeGreaterThan(40);
    for (const name of names) {
      const expected = themeColors.channels(LIGHT[name]);
      expect(root[`--color-${name}`], name).toBe(expected);
      expect(root[`--ink-${name}`], name).toBe(expected);
    }
  });

  it("channels() is the hex, channel by channel", () => {
    expect(themeColors.channels("#2e6853")).toBe("46 104 83");
    expect(() => themeColors.channels("#2e685")).toThrow();
  });
});

describe("dark mode: .dark carries only what changes", () => {
  it("names every colorsDark fill and colorsDarkInk ink, and nothing equal to light", () => {
    const { ".dark": dark, ":root": root } = pluginOutput();
    for (const [name, hex] of Object.entries(darkTokens.colorsDark)) {
      if (hex.toLowerCase() !== LIGHT[name].toLowerCase()) {
        expect(dark[`--color-${name}`], name).toBe(themeColors.channels(hex));
      }
    }
    for (const [name, hex] of Object.entries(darkTokens.colorsDarkInk)) {
      expect(dark[`--ink-${name}`], name).toBe(themeColors.channels(hex));
    }
    for (const [prop, value] of Object.entries(dark))
      expect(root[prop], prop).not.toBe(value);
  });
});

describe("Tailwind routes fills and inks to their variables", () => {
  const theme = resolveConfig(tailwindConfig).theme;
  it.each(["backgroundColor", "gradientColorStops", "ringOffsetColor"])(
    "%s uses the fill",
    (key) => {
      expect(theme[key].primary).toBe(
        "rgb(var(--color-primary) / <alpha-value>)",
      );
    },
  );
  it.each([
    "textColor",
    "borderColor",
    "divideColor",
    "ringColor",
    "outlineColor",
    "fill",
    "stroke",
    "textDecorationColor",
    "placeholderColor",
    "caretColor",
  ])("%s uses the ink", (key) => {
    expect(theme[key].primary).toBe("rgb(var(--ink-primary) / <alpha-value>)");
  });
  it("stock Tailwind colours are untouched", () => {
    expect(theme.textColor.white).toBe("#fff");
  });
});

describe("dark palette contrast (docs/DESIGN.md «Dark mode palette»)", () => {
  const dark = themeColors.themeColorValues("dark");
  const grounds = [
    "background",
    "background-alt",
    "surface-card",
    "surface-floating",
  ].map((name) => dark.fill[name]);
  const inks = [
    "text",
    "fg-muted",
    "muted",
    ...Object.keys(darkTokens.colorsDarkInk),
  ];

  it.each(inks)("ink %s is at least 4.5:1 on every dark ground", (name) => {
    for (const ground of grounds)
      expect(contrast(dark.ink[name], ground)).toBeGreaterThanOrEqual(4.5);
  });

  it("the primary button: white label 4.5:1, boundary 3:1 against the page", () => {
    expect(contrast(dark.fill.primary, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast(dark.fill.primary, dark.fill.background),
    ).toBeGreaterThanOrEqual(3);
    expect(
      contrast(dark.fill["primary-dark"], "#ffffff"),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ["green-50", "primary"],
    ["green-100", "primary"],
    ["danger-50", "danger-700"],
    ["danger-100", "danger-700"],
    ["danger-200", "danger-700"],
    ["warning-50", "warning-700"],
    ["warning-100", "warning-700"],
    ["warning-200", "warning-700"],
  ])("tint %s carries %s ink at 4.5:1", (tint, ink) => {
    expect(contrast(dark.ink[ink], dark.fill[tint])).toBeGreaterThanOrEqual(
      4.5,
    );
  });
});
