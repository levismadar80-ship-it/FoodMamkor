// @ts-check
/**
 * Module:   city-label-server
 * Purpose:  placeNamesFor(locale) for the layout, and cityLabelFor(locale,
 *           city) for server components, page titles and descriptions.
 * Does NOT: run in the browser (the list would land in every page's script).
 * Related:  lib/city-label.js, lib/place-names-context.js (the client side).
 * History:  MEH-4467 (creation).
 */
import "server-only";

import "server-only";
import { cityLabel } from "@/lib/city-label";
import DATA from "@/data/place-names-en.json";
import { languageOf } from "@/i18n/languages";

/** Hebrew is how a town is stored, so it needs no list. */
const NAMES = { he: null, en: DATA.places };

/** @param {string} locale @returns {import("@/lib/city-label").PlaceNames} */
export function placeNamesFor(locale) {
  return NAMES[languageOf(locale).closest];
}

/**
 * @template {string | null | undefined} T
 * @param {string} locale
 * @param {T} city
 */
export function cityLabelFor(locale, city) {
  return cityLabel(placeNamesFor(locale), city);
}
