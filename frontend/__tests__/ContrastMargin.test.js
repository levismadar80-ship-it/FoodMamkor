/**
 * Every colour clears the contrast minimum with room to spare (Sapir
 * 24/12/2026: «המינימום ממש קרוב וכדאי לתקן אותו … בכללי בהכל»; docs/DESIGN.md
 * «Contrast targets»).
 *
 * WCAG AA asks 4.5 for text and 3 for a field edge. Several tokens stood at
 * 4.6 to 4.9, so a tint, a faded parent or a cheap screen took them under it.
 * Our own targets are higher, and each ink token has one role:
 *   read     7    sentences, hints, dates, prices
 *   label    5.5  links, coloured labels, status words, button labels
 *   edge     3.5  field borders, icons
 * A token used as `text-<token>` with no role here fails the last test, so a
 * new colour cannot come in unmeasured.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import themeColors from "../theme-colors.js";

const ROOT = path.resolve(__dirname, "..");
const TARGET = { read: 7, label: 5.5, edge: 3.5 };

const ROLE = {
  text: "read",
  "fg-muted": "read",
  muted: "read",
  primary: "label",
  "primary-dark": "label",
  "action-primary": "label",
  "action-primary-hover": "label",
  "state-selected": "label",
  "green-500": "label",
  "green-700": "label",
  accent: "label",
  "gold-deep": "label",
  error: "label",
  "danger-600": "label",
  "danger-700": "label",
  "danger-800": "label",
  "warning-700": "label",
  "warning-800": "label",
  "warning-900": "label",
  "danger-900": "label",
  control: "edge",
};
// Light inks for dark grounds only; measured on those grounds below.
const ON_DARK = ["background", "surface", "green-50", "green-100", "gold-on-dark", "error-on-dark", "surface-card", "background-alt"];
// Used as `text-` only on a mark that carries no words; listed with where.
const GLYPH_ONLY = {
  "danger-500": "hearts and status dots beside a number (admin)",
  border: "the \"·\" between two facts",
  "green-300": "the dot of an open order in the home bar, aria-hidden",
};

const PAGE = ["background", "surface", "surface-card", "surface-floating"];
// `background-alt` is the darkest light ground. These take their darker partner
// there (primary → primary-dark, accent → gold-deep, error → danger-700, warning-700 → 800).
const NOT_ON_ALT = ["primary", "action-primary", "green-500", "accent", "error", "danger-600", "warning-700"];

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function luminance(c) {
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const blend = (top, under, alpha) => top.map((v, i) => v * alpha + under[i] * (1 - alpha));

/** Pairs under target, as «ink on ground = ratio», so a red names the colour. */
function misses(mode) {
  const { fill, ink } = themeColors.themeColorValues(mode);
  const out = [];
  const need = (name, ground, a, b, min) => {
    const r = contrast(a, b);
    if (r < min) out.push(`${name} on ${ground} = ${r.toFixed(2)} (needs ${min})`);
  };
  for (const [name, role] of Object.entries(ROLE)) {
    for (const g of PAGE) need(name, g, rgb(ink[name]), rgb(fill[g]), TARGET[role]);
    if (mode === "dark" || !NOT_ON_ALT.includes(name))
      // Hints on the tan ground: 6, over a full step from the 4.5 floor (DESIGN.md says so).
      need(name, "background-alt", rgb(ink[name]), rgb(fill["background-alt"]), name === "muted" ? 6 : TARGET[role]);
  }
  // Labels on the green tint, and on the status tints.
  for (const [name, tint] of [
    ["primary", "green-50"], ["primary-dark", "green-50"], ["primary-dark", "green-100"], ["green-700", "green-100"], ["accent", "green-50"],
    ["error", "danger-50"], ["danger-600", "danger-50"], ["danger-700", "danger-50"], ["danger-700", "danger-100"],
    ["warning-700", "warning-50"], ["warning-700", "warning-100"], ["warning-800", "warning-100"], ["warning-800", "warning-200"],
  ]) need(name, tint, rgb(ink[name]), rgb(fill[tint]), TARGET.label);
  // Light inks on the grounds they are used on: the green band, the gold and the red fills.
  for (const f of ["primary", "primary-dark"]) for (const n of ["background", "surface", "green-50"])
    if (mode === "light" || n === "background") need(n, `bg-${f}`, rgb(ink[n]), rgb(fill[f]), TARGET.label);
  need("gold-on-dark", "bg-primary (rules and focus rings)", rgb(ink["gold-on-dark"]), rgb(fill.primary), TARGET.edge);
  // Labels on a see-through tint of a colour, over a card and over the page.
  for (const [name, tint, alpha, grounds] of [
    ["primary", "primary", 0.1, mode === "dark" ? ["background", "surface-card"] : ["surface-card"]],
    ["primary-dark", "primary", 0.1, ["background", "surface-card"]],
    ["gold-deep", "accent", 0.1, ["background", "surface-card"]],
    ["accent", "accent", 0.1, ["surface-card"]],
    ["gold-deep", "gold-on-dark", 0.3, ["background", "surface-card"]],
    ["gold-deep", "gold-on-dark", 0.4, ["background", "surface-card"]],
  ]) for (const g of grounds) need(name, `${tint}/${alpha * 100} over ${g}`, rgb(ink[name]), blend(rgb(fill[tint]), rgb(fill[g]), alpha), TARGET.label);
  // Words on a coloured button or band.
  for (const f of ["primary", "action-primary", "action-primary-hover", "state-selected", "primary-dark", "green-500", "green-700", "accent", "danger-600", "danger-700"])
    need("white", `bg-${f}`, [255, 255, 255], rgb(fill[f]), TARGET.label);
  return out;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (/__tests__|\.(test|spec)\.|node_modules|\.next/.test(p)) continue;
    if (e.isDirectory()) walk(p, out);
    else if (/\.(jsx?|tsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("contrast margin", () => {
  it.each(["light", "dark"])("%s mode: every token pair is over our target", (mode) => {
    expect(misses(mode)).toEqual([]);
  });

  it("the measure is right: black on white is 21, and today's old gold on cream was 4.61", () => {
    expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 1);
    expect(contrast(rgb("#896714"), rgb("#f5f0e8"))).toBeCloseTo(4.61, 1);
  });

  it("the WhatsApp greens in globals.css: 5.5 for white on the fill, 5.5 for the ink on cream", () => {
    const css = fs.readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
    const rule = (sel) => css.match(new RegExp(`\\${sel} \\{\\s*@apply ([^;]+);`))[1];
    const white = [255, 255, 255];
    const [fillHex, hoverHex] = rule(".btn-whatsapp").match(/bg-\[(#\w{6})\]/g).map((m) => m.slice(4, 11));
    expect(contrast(white, rgb(fillHex))).toBeGreaterThanOrEqual(5.5);
    expect(contrast(white, rgb(hoverHex))).toBeGreaterThan(contrast(white, rgb(fillHex)));
    for (const sel of [".text-whatsapp"])
      expect(contrast(rgb(rule(sel).match(/text-\[(#\w{6})\]/)[1]), rgb("#fbf8f2")), sel).toBeGreaterThanOrEqual(5.5);
  });

  // Source text on purpose: which classes exist is a fact about the source,
  // like a lint rule; the colours themselves are measured above.
  it("every token used as text has a role, so its contrast is measured", () => {
    const { ink } = themeColors.themeColorValues("light");
    const known = new Set([...Object.keys(ROLE), ...ON_DARK, ...Object.keys(GLYPH_ONLY)]);
    const names = Object.keys(ink).sort((a, b) => b.length - a.length).join("|");
    const re = new RegExp(`(?<![\\w-])text-(${names})(?![\\w-])`, "g");
    const found = {};
    for (const dir of ["app", "components", "lib"])
      for (const f of walk(path.join(ROOT, dir)))
        for (const m of fs.readFileSync(f, "utf8").matchAll(re)) (found[m[1]] ??= new Set()).add(path.relative(ROOT, f));
    expect(Object.keys(found).length).toBeGreaterThan(12);
    const unmeasured = Object.entries(found).filter(([n]) => !known.has(n)).map(([n, f]) => `text-${n}: ${[...f].join(", ")}`);
    expect(unmeasured).toEqual([]);
  });
});
