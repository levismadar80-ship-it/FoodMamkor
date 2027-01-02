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
/** @type {Set<string> | undefined} */
let names;

function fromPage() {
  names ??= new Set(JSON.parse(document.getElementById("ui-names")?.textContent || "[]"));
  return names;
}

export { fromPage as uiNameSet };
