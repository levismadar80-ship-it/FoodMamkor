// @ts-check
/**
 * Module:   ui-names-list
 * Purpose:  The names of buttons, tabs and fields, for the server and the tests.
 * Touches:  reads lib/ui-names.json.
 * Does NOT: reach a browser. package.json "imports" gives a browser
 *           lib/ui-names-list.browser.js for the same "#ui-names-list".
 * Related:  lib/ui-names.js (what is done with the names).
 * History:  MEH-4467 (creation).
 */
import NAMES from "./ui-names.json";

const names = new Set(Object.values(NAMES).flat());

export const uiNameSet = () => names;

/** The list one page carries. @param {string} locale @returns {string} JSON that is safe inside a script tag */
export const uiNamesJson = (locale) => JSON.stringify(/** @type {Record<string, string[]>} */ (NAMES)[locale] ?? []).replaceAll("<", "\\u003c");
