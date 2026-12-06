// @ts-check
/**
 * Module:   theme-choice
 * Purpose:  MEH-4353 — the visitor's colour theme, as Claude's own setting
 *           offers it: light (the default, Sapir 06/12), dark, or system
 *           (follows the device, so a phone that turns dark at night turns
 *           the site dark too). Stored in localStorage under THEME_KEY;
 *           lib/prehydration-flags-inline.js copies it to <html data-theme>
 *           before the first paint, and theme-colors.js + app/globals.css
 *           paint from that attribute. Light writes no attribute.
 * Related:  PrehydrationFlags.test.jsx holds the inline script to these
 *           values (an inline script cannot import).
 */

export const THEME_KEY = "theme";

/** @typedef {"light" | "dark" | "system"} ThemeChoice */

/** @type {ThemeChoice[]} */
export const THEME_CHOICES = ["light", "dark", "system"];

/** Values that put a data-theme attribute on <html>; light is no attribute. */
export const THEME_ATTRIBUTE_VALUES = ["dark", "system"];

/**
 * The choice this page is showing, read from <html data-theme> (the pre-paint
 * script set it from storage). Light is no attribute.
 * @returns {ThemeChoice}
 */
export function currentThemeChoice() {
  if (typeof document === "undefined") return "light";
  const value = document.documentElement.getAttribute("data-theme");
  return value === "dark" || value === "system" ? value : "light";
}

/**
 * Store a choice and repaint at once: the attribute drives the CSS, so no
 * reload. Light removes both the key and the attribute (the default).
 * @param {ThemeChoice} choice
 */
export function applyThemeChoice(choice) {
  const root = document.documentElement;
  if (THEME_ATTRIBUTE_VALUES.includes(choice)) root.setAttribute("data-theme", choice);
  else root.removeAttribute("data-theme");
  try {
    if (THEME_ATTRIBUTE_VALUES.includes(choice)) window.localStorage.setItem(THEME_KEY, choice);
    else window.localStorage.removeItem(THEME_KEY);
  } catch {
    // Private mode or storage off: the page still switches, for this visit.
  }
}
