// @ts-check
/**
 * Module:   ui-names-list.browser
 * Purpose:  The same list as lib/ui-names-list.js, in a browser: read once from
 *           the <script id="ui-names"> that app/[locale]/layout.js writes. In the
 *           scripts it was 4 KB on every page, in both languages, and took /map
 *           over its budget (e2e/flows/60-first-load-js-budget.spec.ts).
 * Does NOT: fail without it: a page outside the layout shows the quotation marks.
 * Related:  package.json "imports" ("#ui-names-list"), lib/ui-names.js.
 * History:  MEH-4467 (creation).
 */
let text = "";
/** @type {string[]} */
let names = [];

/**
 * The same array until the page's list changes: the language button swaps it
 * with no reload, and lib/ui-names.js builds its set again then.
 * @returns {string[]}
 */
export default function readNames() {
  const now = document.getElementById("ui-names")?.textContent || "[]";
  if (now !== text) {
    text = now;
    names = JSON.parse(now);
  }
  return names;
}
