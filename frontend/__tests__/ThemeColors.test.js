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
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import tailwind from "tailwindcss";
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

  it("reads every hex line of each map: count checked against a plain line count", () => {
    // An independent count of the `  key: "#hex"` lines between each map's
    // header and the next top-level key, so a parser that drops or stops early
    // goes red even though the committed JSON came from the same parser.
    for (const name of ["colorsDark", "colorsDarkInk"]) {
      const block = DESIGN_MD.split(new RegExp(`^${name}:\\r?$`, "m"))[1].split(
        /^\S/m,
      )[0];
      const lines = block.match(/^ {2}[\w-]+: "#[0-9A-Fa-f]{6}"\r?$/gm) ?? [];
      expect(lines.length, name).toBeGreaterThan(10);
      expect(Object.keys(darkTokens[name]).length, name).toBe(lines.length);
    }
  });

  it("reads a CRLF checkout the same as LF (Windows core.autocrlf)", () => {
    expect(exportDarkTokens(DESIGN_MD.replace(/\n/g, "\r\n"))).toEqual(
      darkTokens,
    );
  });

  it("refuses a token listed twice", () => {
    const twice = DESIGN_MD.replace(
      '  background: "#1A1815"',
      '  background: "#1A1815"\n  background: "#000000"',
    );
    expect(() => readMap(twice, "colorsDark")).toThrow(/listed twice/);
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

describe("dark mode: the dark block carries only what changes", () => {
  it("names every colorsDark fill and colorsDarkInk ink, and nothing equal to light", () => {
    const { [themeColors.DARK_SELECTOR]: dark, ":root": root } = pluginOutput();
    for (const [name, hex] of Object.entries(darkTokens.colorsDark)) {
      if (hex.toLowerCase() !== LIGHT[name].toLowerCase()) {
        expect(dark[`--color-${name}`], name).toBe(themeColors.channels(hex));
      }
    }
    for (const [name, hex] of Object.entries(darkTokens.colorsDarkInk)) {
      // An ink that keeps its light value (green-50, on a dark scrim) is
      // left out of the block, and the light :root value applies.
      const keepsLight = hex.toLowerCase() === LIGHT[name].toLowerCase();
      expect(dark[`--ink-${name}`], name).toBe(
        keepsLight ? undefined : themeColors.channels(hex),
      );
    }
    for (const [prop, value] of Object.entries(dark))
      expect(root[prop], prop).not.toBe(value);
  });
});

describe("the real build emits the variables", () => {
  // Compiles `@tailwind base` through the repo's own config: if the plugin is
  // dropped from `plugins`, every token class points at an undefined variable
  // and the page loses its colours, while the unit checks above stay green.
  it("compiled base CSS carries :root light values and the dark block, even with no «dark» in content", async () => {
    const cfg = { ...tailwindConfig, content: [{ raw: "" }] };
    const { css } = await postcss([tailwind(cfg)]).process("@tailwind base;", {
      from: undefined,
    });
    const flat = css.replace(/\s+/g, " ");
    expect(flat).toMatch(
      /:root \{[^}]*--color-primary: 46 104 83;[^}]*--ink-primary: 46 104 83;/,
    );
    expect(flat).toMatch(
      /:root\[data-theme="dark"\] \{[^}]*--color-primary: 51 114 89;[^}]*--ink-primary: 127 174 147;/,
    );
    // MEH-4467: a line with no colour of its own (`border-t`, `divide-y`) is
    // the border token, not Tailwind's fixed gray-200, near white at night.
    expect(flat).toMatch(/\*, ::before, ::after \{[^}]*border-color: rgb\(var\(--ink-border\) \/ 1\);/);
    // MEH-4353: the «system» choice reaches the same block while the device
    // is dark. Light, the default, has no attribute and no dark block.
    expect(flat).toMatch(
      /@media \(prefers-color-scheme: dark\) \{ :root\[data-theme="system"\] \{[^}]*--color-background: 26 24 21;[^}]*--ink-text: 236 230 218;/,
    );
  });
});

describe("the hint inside an empty field (MEH-4467)", () => {
  it("the last rule for ::placeholder in the built stylesheet is `muted`, not Tailwind's pale grey", async () => {
    const cfg = { ...tailwindConfig, content: [{ raw: "" }] };
    const source = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
    const { root } = await postcss([tailwind(cfg)]).process(source, { from: undefined });
    for (const field of ["input::placeholder", "textarea::placeholder"]) {
      const colours = [];
      root.walkRules((rule) => {
        if (rule.selectors.includes(field)) rule.walkDecls("color", (d) => colours.push(d.value));
      });
      expect(colours.at(-1), field).toContain("--ink-muted");
    }
  });
});

describe("automatic mode has its own media-query block", () => {
  it("the media query holds only the data-theme=system selector", () => {
    const out = pluginOutput();
    const media = out[themeColors.DEVICE_DARK_MEDIA];
    expect(Object.keys(media)).toEqual([themeColors.DEVICE_DARK_SELECTOR]);
    // Values: the compiled-CSS regex above reads them from the real build.
    expect(Object.keys(out[themeColors.DARK_SELECTOR]).length).toBeGreaterThan(40);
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
  it.each(["borderColor", "divideColor", "ringColor", "outlineColor"])(
    "%s: a ground token (cut-out ring, badge edge) follows the fill, text does not",
    (key) => {
      // A map pin's white edge (border-surface) stays an ink, so it stays white.
      expect(theme[key].surface).toBe("rgb(var(--ink-surface) / <alpha-value>)");
      for (const name of themeColors.GROUND_TOKENS) {
        expect(theme[key][name], name).toBe(
          `rgb(var(--color-${name}) / <alpha-value>)`,
        );
        expect(theme.textColor[name], name).toBe(
          `rgb(var(--ink-${name}) / <alpha-value>)`,
        );
      }
    },
  );
  it("every token, not only primary, is routed", () => {
    for (const name of Object.keys(LIGHT)) {
      expect(theme.backgroundColor[name], name).toBe(
        `rgb(var(--color-${name}) / <alpha-value>)`,
      );
      expect(theme.textColor[name], name).toBe(
        `rgb(var(--ink-${name}) / <alpha-value>)`,
      );
    }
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
  // Inks for dark-green grounds and photo scrims only (below): they keep
  // their light value.
  const ON_GREEN = ["green-50", "green-100", "background", "surface"];
  const inks = [
    "text",
    "fg-muted",
    "muted",
    ...Object.keys(darkTokens.colorsDarkInk).filter((n) => !ON_GREEN.includes(n)),
  ];

  it.each(ON_GREEN)(
    "on-green ink %s stays light: 4.5:1 on the footer fill (primary-dark)",
    (name) => {
      // Cream turns white at night: on the lighter night green, cream words
      // stood at 4.5 exactly (docs/DESIGN.md «Contrast targets»).
      const expected = name === "background" ? "#ffffff" : LIGHT[name].toLowerCase();
      expect(dark.ink[name].toLowerCase()).toBe(expected);
      expect(contrast(dark.ink[name], dark.fill["primary-dark"])).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each(["background", "surface"])(
    "on-green ink %s: 4.5:1 on a bg-primary band in dark mode",
    (name) => {
      expect(contrast(dark.ink[name], dark.fill.primary)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it.each(inks)("ink %s is at least 4.5:1 on every dark ground", (name) => {
    for (const ground of grounds)
      expect(contrast(dark.ink[name], ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["primary", "green-500", "action-primary"])(
    "button fill %s: white label 4.5:1, boundary 3:1 against the page",
    (name) => {
      expect(contrast(dark.fill[name], "#ffffff")).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(dark.fill[name], dark.fill.background),
      ).toBeGreaterThanOrEqual(3);
    },
  );

  it.each([
    "primary-dark",
    "green-700",
    "action-primary-hover",
    "state-selected",
  ])("hover/selected fill %s keeps a white label at 4.5:1", (name) => {
    expect(contrast(dark.fill[name], "#ffffff")).toBeGreaterThanOrEqual(4.5);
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

describe("field edges (WCAG 1.4.11, MEH-4467)", () => {
  it.each(["light", "dark"])("`control` is 3:1 or more on every ground, %s mode", (mode) => {
    const { fill, ink } = themeColors.themeColorValues(mode);
    for (const ground of ["background", "background-alt", "surface", "surface-card", "surface-floating"])
      expect(contrast(ink.control, fill[ground]), ground).toBeGreaterThanOrEqual(3);
  });
});

describe("MEH-4358: the picker previews carry a whole mode of their own", () => {
  it("the light and dark preview scopes set every variable, so a page in the other mode cannot leak in", () => {
    const out = pluginOutput();
    const root = out[":root"];
    const lightScope = out[themeColors.PREVIEW_LIGHT_SELECTOR];
    const darkScope = out[themeColors.PREVIEW_DARK_SELECTOR];
    expect(lightScope).toEqual(root);
    expect(Object.keys(darkScope).sort()).toEqual(Object.keys(root).sort());
    // Dark values where dark differs, light values where it does not.
    for (const [prop, value] of Object.entries(out[themeColors.DARK_SELECTOR]))
      expect(darkScope[prop], prop).toBe(value);
    expect(darkScope["--color-background"]).toBe("26 24 21");
  });
});
