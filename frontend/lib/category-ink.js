// @ts-check
/**
 * Module:   category-ink
 * Purpose:  the inline style of a category glyph: its own colour by day, a
 *           lighter one of the same hue at night (`.cat-ink`, globals.css).
 * Does NOT: pick the category's colour (lib/category-registry.js), or colour
 *           the map pins, which sit on the map and not on the page ground.
 * Related:  app/globals.css (.cat-ink), __tests__/CategoryInk.test.js
 */
import { COLOR } from "./color-tokens";

// Same hue, full saturation, lightened in OKLCH to 4.6:1 on the night card.
// Mixing with white read as washed out, so each colour has its own value.
const NIGHT = Object.freeze({
  "#c04040": "#e4625e",
  [COLOR.primary.toLowerCase()]: "#5d9780",
  "#3b72ad": "#578fcc",
  [COLOR.accent.toLowerCase()]: "#a78746",
  "#a8681a": "#bf7d35",
  "#9b59b6": "#b471d0",
});

/**
 * @param {string | undefined} color
 * @returns {import("react").CSSProperties | undefined}
 */
export function catInk(color) {
  if (!color) return undefined;
  return /** @type {any} */ ({ color, "--cat-ink-night": NIGHT[color.toLowerCase()] ?? color });
}
