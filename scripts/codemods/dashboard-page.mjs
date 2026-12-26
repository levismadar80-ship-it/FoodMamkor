#!/usr/bin/env node
// Codemod (MEH-4480): a dashboard page's hand-written shell
//   <div className="max-w-Nxl mx-auto px-4 py-N" [data-testid="x"]> <PageHeader …/> … </div>
// becomes
//   <DashboardPage template="T" [data-testid="x"] …PageHeader props> … </DashboardPage>
// and the PageHeader import becomes the DashboardPage import.
//
// Usage: node scripts/codemods/dashboard-page.mjs <template> <file> [<file> …]
//   template: list | form | settings | day | overview (frontend/components/ui/DashboardPage.jsx)
// Exits 1 and leaves a file untouched when its shape is not the one above.
// Paired with the lint rule design-system/dashboard-page-template (standing
// rule 8/12/2026: every component replacement ships a lint rule + a codemod).
import { readFileSync, writeFileSync } from "node:fs";

const TEMPLATES = new Set(["list", "form", "settings", "day", "overview"]);
const [template, ...files] = process.argv.slice(2);
if (!TEMPLATES.has(template) || files.length === 0) {
  console.error("usage: dashboard-page.mjs <list|form|settings|day|overview> <file>…");
  process.exit(2);
}

/** Index just past the JSX element that starts at `start` and ends in "/>", skipping {…} expressions. */
function endOfSelfClosing(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (depth === 0 && c === "/" && src[i + 1] === ">") return i + 2;
    else if (depth === 0 && c === ">") return -1; // not self-closing
  }
  return -1;
}

/** Index of the </div> that closes the <div opened at `open`. */
function matchingClose(src, open) {
  const re = /<div\b[^>]*?(\/?)>|<\/div>/g;
  re.lastIndex = open;
  let depth = 0;
  for (let m; (m = re.exec(src)); ) {
    if (m[0] === "</div>") {
      depth--;
      if (depth === 0) return m.index;
    } else if (m[1] !== "/") depth++;
  }
  return -1;
}

let failed = 0;
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const ph = src.search(/<PageHeader\b/);
  const shellRe = /<div className="max-w-(?:2xl|3xl|5xl) mx-auto px-4 py-(?:10|12)"( data-testid="[^"]+")?>/g;
  let shell = null;
  for (let m; (m = shellRe.exec(src)) && m.index < ph; ) shell = m;
  const phEnd = ph >= 0 ? endOfSelfClosing(src, ph) : -1;
  const close = shell ? matchingClose(src, shell.index) : -1;
  // A second PageHeader would be left without its import, and markup between
  // the shell and the header would move below it: both are for a person.
  const oneHeader = (src.match(/<PageHeader\b/g) ?? []).length === 1;
  const headerFirst = shell && src.slice(shell.index + shell[0].length, ph).trim() === "";
  if (!oneHeader || !headerFirst || phEnd < 0 || close < phEnd) {
    console.error(`skip ${file}: shape not recognised`);
    failed++;
    continue;
  }
  // PageHeader's props, minus the tag name and the "/>".
  const props = src.slice(ph + "<PageHeader".length, phEnd - 2).trimEnd();
  // A PageHeader data-testid becomes headerTestId (the page's own testid stays on the shell).
  const headerProps = props.replace(/\bdata-testid=/, "headerTestId=");
  // Keep the file's layout: a multi-line PageHeader keeps one prop per line.
  const indent = src.slice(src.lastIndexOf("\n", shell.index) + 1, shell.index);
  const multi = headerProps.startsWith("\n");
  const sep = multi ? `\n${indent}  ` : " ";
  const testId = shell[1] ? `${sep}${shell[1].trim()}` : "";
  const open = multi
    ? `<DashboardPage${sep}template="${template}"${testId}${headerProps.replace(/\n {2}/g, "\n")}\n${indent}>`
    : `<DashboardPage template="${template}"${testId}${headerProps}>`;
  // Drop the PageHeader element and the whitespace before it.
  const before = src.slice(0, shell.index) + open + src.slice(shell.index + shell[0].length, ph).replace(/\s+$/, "");
  const out =
    before +
    src.slice(phEnd, close) +
    "</DashboardPage>" +
    src.slice(close + "</div>".length);
  const imported = out.replace(
    /import PageHeader from "@\/components\/ui\/PageHeader";/,
    'import DashboardPage from "@/components/ui/DashboardPage";',
  );
  if (imported === out) {
    console.error(`skip ${file}: no PageHeader import`);
    failed++;
    continue;
  }
  writeFileSync(file, imported);
  console.log(`ok   ${file} → ${template}`);
}
process.exit(failed ? 1 : 0);
