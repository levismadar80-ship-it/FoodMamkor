// @ts-check
"use client";

/**
 * Module:   use-theme-choice
 * Purpose:  MEH-4358 — the theme choice the page shows now, as React state,
 *           for the pickers (components/ThemePicker.jsx, the desktop account
 *           menu in Header.jsx). Built on React's useSyncExternalStore: the
 *           store is the <html data-theme> attribute, watched with a
 *           MutationObserver, so every picker on the page follows a pick
 *           made in any other one, and no effect copies it into state.
 *           The server snapshot is null (the server cannot know the choice);
 *           the CSS marks the right option from the first frame anyway.
 * Related:  lib/theme-choice.js (read / apply).
 */

import { useSyncExternalStore } from "react";
import { currentThemeChoice } from "@/lib/theme-choice";

/** @param {() => void} onChange */
function watchThemeAttribute(onChange) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

const getServerSnapshot = () => null;

/** @returns {import("@/lib/theme-choice").ThemeChoice | null} */
export function useThemeChoice() {
  return useSyncExternalStore(watchThemeAttribute, currentThemeChoice, getServerSnapshot);
}
