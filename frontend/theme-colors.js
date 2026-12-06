// MEH-4350: every design-token colour as a CSS variable, so dark mode
// (MEH-4348) can change a value in one place, the dark selector, without touching a
// class anywhere in the app.
//
// Two variables per token, because in dark mode one brand green cannot be both a
// button fill and a text colour (docs/DESIGN.md «Dark mode palette»):
//   --color-<token>  the FILL: bg-*, gradient stops, ring-offset, shadow, accent
//   --ink-<token>    the INK:  text-*, border-* (and divide-*), ring-*, outline-*,
//                    fill-*, stroke-*, decoration-*, placeholder-*, caret-*
// In light mode both carry the token's one value from tailwind.tokens.json, so
// the rendered colour of every class is what it was before this file existed.
// The dark selector (DARK_SELECTOR below) carries the values of theme-dark.tokens.json (generated from the
// `colorsDark` / `colorsDarkInk` maps in docs/DESIGN.md): a token missing from
// colorsDark keeps its light value; a token missing from colorsDarkInk uses its
// dark fill as ink.
//
// The variables hold space-separated channels ("46 104 83"), the form Tailwind
// v3 needs for `<alpha-value>`, so `bg-primary/10` keeps working.
//
// CommonJS because tailwind.config.js requires it. Guard:
// __tests__/ThemeColors.test.js.
const tokens = require("./tailwind.tokens.json");
const darkTokens = require("./theme-dark.tokens.json");

const LIGHT = tokens.theme.extend.colors;
const TOKEN_NAMES = Object.keys(LIGHT);

function channels(hex) {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!match) throw new Error(`theme-colors: «${hex}» is not a #rrggbb colour`);
  return match
    .slice(1)
    .map((pair) => parseInt(pair, 16))
    .join(" ");
}

function assertKnown(map, name) {
  for (const key of Object.keys(map)) {
    if (!(key in LIGHT)) {
      throw new Error(
        `theme-colors: ${name}.${key} is not a colour token in docs/DESIGN.md`,
      );
    }
  }
}
assertKnown(darkTokens.colorsDark, "colorsDark");
assertKnown(darkTokens.colorsDarkInk, "colorsDarkInk");

/** The hex of every token in one mode: { fill: {token: hex}, ink: {token: hex} }. */
function themeColorValues(mode) {
  const fill = {};
  const ink = {};
  for (const name of TOKEN_NAMES) {
    if (mode === "dark") {
      fill[name] = darkTokens.colorsDark[name] ?? LIGHT[name];
      ink[name] = darkTokens.colorsDarkInk[name] ?? fill[name];
    } else {
      fill[name] = LIGHT[name];
      ink[name] = LIGHT[name];
    }
  }
  return { fill, ink };
}

const byToken = (prefix) =>
  Object.fromEntries(
    TOKEN_NAMES.map((name) => [
      name,
      `rgb(var(--${prefix}-${name}) / <alpha-value>)`,
    ]),
  );

/** Tailwind colour scales: fill for backgrounds, ink for text and lines. */
const fillColors = byToken("color");
const inkColors = byToken("ink");

function declarations(values, only) {
  const out = {};
  for (const name of TOKEN_NAMES) {
    for (const [prefix, role] of [
      ["color", "fill"],
      ["ink", "ink"],
    ]) {
      if (only && only[role][name] === values[role][name]) continue;
      out[`--${prefix}-${name}`] = channels(values[role][name]);
    }
  }
  return out;
}

/**
 * The selector that turns dark mode on. An attribute, not a `.dark` class:
 * Tailwind v3 only emits a plugin rule whose selector is a class when that
 * class name appears in the scanned content, so a `.dark` block could vanish
 * from the build without an error (measured 06/12: compiled with empty
 * content, `.dark {…}` was missing). next-themes writes this attribute
 * (`attribute="data-theme"`, step C).
 */
const DARK_SELECTOR = ':root[data-theme="dark"]';

/** Tailwind plugin: light values on :root, the ones that change in dark mode. */
function themeColorVariables({ addBase }) {
  const light = themeColorValues("light");
  addBase({
    ":root": declarations(light),
    [DARK_SELECTOR]: declarations(themeColorValues("dark"), light),
  });
}

module.exports = {
  DARK_SELECTOR,
  channels,
  themeColorValues,
  fillColors,
  inkColors,
  themeColorVariables,
};
