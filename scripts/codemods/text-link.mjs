#!/usr/bin/env node
/**
 * Takes off a text link what `.text-link` (app/globals.css) already gives it:
 * the focus ring, the corner the ring needs, the hover ink, the disabled look,
 * and a second bold weight. MEH-4821.
 * Run from frontend/:  node ../scripts/codemods/text-link.mjs [--check]
 */
import fs from "node:fs";
import path from "node:path";

const OWNED = /^(focus-ring|focus(-visible)?:outline-none|focus-visible:ring-(2|primary|offset-\d)|rounded(-sm|-md)?|hover:text-(primary-dark|primary|text)|hover:opacity-\d+|transition(-colors|-opacity)?|disabled:(opacity-50|cursor-not-allowed|no-underline))$/;
const SHAPE = /(^|\s)(bg-|border(\s|$|-)|focus-visible:ring-(?!2|primary|offset))/;
const check = process.argv.includes("--check");

/** @param {string} dir @returns {string[]} */
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? files(path.join(dir, e.name)) : /\.jsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);

/** @param {string} classes */
export function bare(classes) {
  if (!/(^|\s)text-link(\s|$)/.test(classes) || SHAPE.test(classes)) return classes;
  return classes.split(" ").filter((c) => !OWNED.test(c)).map((c) => (c === "font-semibold" ? "font-medium" : c === "text-action-primary" ? "text-primary" : c)).join(" ");
}

let n = 0;
for (const f of [...files("app"), ...files("components")]) {
  const was = fs.readFileSync(f, "utf8");
  const now = was.replace(/(["`])([^"`\n{}]*\btext-link\b[^"`\n{}]*)\1/g, (all, q, classes) => {
    const out = bare(classes);
    if (out !== classes) { n++; if (check) console.log(`${f}: ${classes}`); }
    return q + out + q;
  });
  if (!check && now !== was) fs.writeFileSync(f, now);
}
console.log(`${n} text links carried a look of their own`);
if (check && n) process.exit(1);
