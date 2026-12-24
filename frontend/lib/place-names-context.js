// @ts-check
"use client";

/**
 * Module:   place-names-context
 * Purpose:  useCityLabel(): the function a client component calls to print a
 *           town. On /en it answers in English, on /he it hands the town back.
 * Does NOT: import the list, or a Hebrew page would load it too. The layout
 *           passes it through components/i18n/PlaceNamesProvider.jsx.
 * Related:  lib/city-label.js (the lookup), app/[locale]/layout.js.
 * History:  MEH-4467 (creation).
 */

import { createContext, useCallback, useContext } from "react";
import { cityLabel } from "@/lib/city-label";

export const PlaceNamesContext = createContext(/** @type {import("@/lib/city-label").PlaceNames} */ (null));

/** @returns {<T extends string | null | undefined>(city: T) => T | string} */
export function useCityLabel() {
  const names = useContext(PlaceNamesContext);
  return useCallback((city) => cityLabel(names, city), [names]);
}

/**
 * The language towns and delivery days are named in: "en" where the English
 * list was handed down, else "he".
 * @returns {"en" | "he"}
 */
export function useNamesLocale() {
  return useContext(PlaceNamesContext) ? "en" : "he";
}
