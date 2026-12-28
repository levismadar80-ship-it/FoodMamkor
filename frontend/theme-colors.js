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

/**
 * MEH-4353: borders, rings and outlines. Same as the ink, except the page
 * tokens: `ring-background` / `border-background` is a cut-out that matches
 * the page under it (the business avatar over its cover, a photo frame), so
 * it follows the fill and turns dark with the page. `text-background` stays
 * an ink: it is the cream text on a green band or a photo scrim. `surface`
 * is not here on purpose: `border-surface` / `ring-surface` are the white
 * edge of a map pin (MapKey.jsx, like MapComponent's pins) and of a logo
 * over a photo, which stay white in dark mode.
 */
const GROUND_TOKENS = ["background", "background-alt"];
const edgeColors = {
  ...inkColors,
  ...Object.fromEntries(GROUND_TOKENS.map((name) => [name, fillColors[name]])),
};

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

/**
 * MEH-4353: the site is light unless the visitor chose otherwise (Sapir
 * 06/12: light is the default). Three choices, as in Claude's own setting:
 * light (no attribute), dark (`data-theme="dark"`, DARK_SELECTOR) and
 * automatic (`data-theme="system"`: dark while the device is dark, which on a
 * phone set to switch at sunset means dark at night). The attribute is set
 * before the first paint by lib/prehydration-flags-inline.js from
 * localStorage, and the rest is CSS, so the first frame is already right.
 */
const DEVICE_DARK_MEDIA = "@media (prefers-color-scheme: dark)";
const DEVICE_DARK_SELECTOR = ':root[data-theme="system"]';

/**
 * MEH-4358: a box that always shows one mode, whatever the page is in: the
 * small previews of the appearance picker (components/ThemePicker.jsx, like
 * the cards in Claude's own setting). Every variable is set on the box, so
 * the token classes inside it paint that mode's colours.
 */
const PREVIEW_LIGHT_SELECTOR = '[data-theme-preview="light"]';
const PREVIEW_DARK_SELECTOR = '[data-theme-preview="dark"]';

/** Tailwind plugin: light values on :root, the ones that change in dark mode. */
function themeColorVariables({ addBase }) {
  const light = themeColorValues("light");
  const dark = declarations(themeColorValues("dark"), light);
  addBase({
    ":root": declarations(light),
    [DEVICE_DARK_MEDIA]: { [DEVICE_DARK_SELECTOR]: dark },
    [DARK_SELECTOR]: dark,
    [PREVIEW_LIGHT_SELECTOR]: declarations(light),
    [PREVIEW_DARK_SELECTOR]: declarations(themeColorValues("dark")),
  });
}

module.exports = {
  DARK_SELECTOR,
  DEVICE_DARK_MEDIA,
  DEVICE_DARK_SELECTOR,
  PREVIEW_LIGHT_SELECTOR,
  PREVIEW_DARK_SELECTOR,
  channels,
  themeColorValues,
  fillColors,
  inkColors,
  edgeColors,
  GROUND_TOKENS,
  themeColorVariables,
};
