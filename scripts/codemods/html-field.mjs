#!/usr/bin/env node
// @ts-check
/**
 * html-field — move a hand-written <select> / <textarea> to ui/Select /
 * ui/Textarea (MEH-4467).
 *
 * Module:   scripts/codemods/html-field.mjs
 * Purpose:  The codemod half of «a component replacement ships a lint rule +
 *           a codemod» for `design-system/no-html-select` and
 *           `no-html-textarea`. It rewrites
 *           `<select className="…">…</select>` to
 *           `<Select inline size="sm|xs" className="…">…</Select>`, drops the
 *           classes ui/Select already draws (border, radius, padding, fill,
 *           text size, focus ring, touch floor) and keeps the layout ones
 *           (width, flex, margins, truncate), then adds the import.
 * Does NOT: touch a <select> whose className is not a plain string literal
 *           (`className={inputClass}`): it prints it as skipped, for a hand
 *           edit. A <textarea> with no `rows` gets `rows={2}` (the HTML
 *           default; ui/Textarea defaults to 3). It does not move a label
 *           into the `label` prop — a
 *           surrounding <label> keeps working with `inline`.
 * Usage:    node scripts/codemods/html-field.mjs [--tag textarea] <file>…
 *           (default tag select; `--dry` prints without writing)
 * Related:  frontend/eslint-rules/design-system.mjs (`no-html-select`,
 *           `no-html-textarea`), frontend/components/ui/Select.jsx,
 *           ui/Textarea.jsx, ui/field.jsx (the look).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../frontend/package.json"));
const { parse } = require("@babel/parser");

/** Classes ui/Select and ui/Textarea draw themselves (field.jsx fieldClasses). */
const LOOK = [
  /^border(-[a-z-]+)?$/, /^rounded(-[a-z0-9]+)?$/, /^p[xy]?-[0-9.]+$/, /^bg-surface(-card)?$/,
  /^bg-background$/, /^text-(sm|xs|base|text)$/, /^focus(-ring|:.*|-visible:.*)$/,
  // min-h-touch and md:min-h-* stay: fieldClasses has no height floor, so the
  // 44px tap floor belongs to the caller (MEH-4467 review).
  /^min-h-(8|9|10|11)$/, /^h-(8|9|10|11)$/, /^input-base$/,
];

/** @param {string} cls */
export function splitClasses(cls) {
  const tokens = cls.split(/\s+/).filter(Boolean);
  const keep = tokens.filter((t) => !LOOK.some((re) => re.test(t)));
  // `.input-base` (EventForm's scoped style) was full width.
  if (tokens.includes("input-base") && !keep.includes("w-full")) keep.unshift("w-full");
  const small = tokens.includes("px-2") || tokens.includes("py-1") || tokens.includes("text-xs");
  return { keep: keep.join(" "), size: small ? "xs" : "sm" };
}

/** @param {any} node @param {(n:any)=>void} fn */
function walk(node, fn) {
  if (!node || typeof node.type !== "string") return;
  fn(node);
  for (const k of Object.keys(node)) {
    if (k === "loc" || k === "start" || k === "end") continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((c) => walk(c, fn));
    else if (v && typeof v.type === "string") walk(v, fn);
  }
}

const COMPONENTS = { select: "Select", textarea: "Textarea" };

/** @param {string} src @param {"select"|"textarea"} [tag] @returns {{ out: string, moved: number, skipped: number[] }} */
export function transform(src, tag = "select") {
  const Comp = COMPONENTS[tag];
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  /** @type {{start:number,end:number,text:string}[]} */
  const edits = [];
  let moved = 0;
  /** @type {number[]} */
  const skipped = [];
  walk(ast, (n) => {
    if (n.type !== "JSXElement" || n.openingElement.name.name !== tag) return;
    const open = n.openingElement;
    const cn = open.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "className");
    if (cn && !(cn.value && cn.value.type === "StringLiteral")) {
      skipped.push(open.loc.start.line);
      return;
    }
    const { keep, size } = splitClasses(cn ? cn.value.value : "");
    edits.push({ start: open.name.start, end: open.name.end, text: `${Comp} inline size="${size}"` });
    if (tag === "textarea" && !open.attributes.some((a) => a.type === "JSXAttribute" && a.name.name === "rows")) {
      edits.push({ start: open.name.end, end: open.name.end, text: " rows={2}" });
    }
    if (cn) {
      edits.push(keep
        ? { start: cn.value.start, end: cn.value.end, text: JSON.stringify(keep) }
        // drop the attribute (the loop below also takes the whitespace before it)
        : { start: cn.start, end: cn.end, text: "" });
    }
    if (n.closingElement) edits.push({ start: n.closingElement.name.start, end: n.closingElement.name.end, text: Comp });
    moved++;
  });
  if (!moved) return { out: src, moved, skipped };
  for (const e of edits) {
    if (e.text === "") {
      let s = e.start;
      while (s > 0 && /\s/.test(src[s - 1])) s--;
      e.start = s;
    }
  }
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (!new RegExp(`from ["']@/components/ui/${Comp}["']`).test(out)) {
    const imports = [...out.matchAll(/^import[^;]*;[ \t]*$/gm)];
    const last = imports[imports.length - 1];
    const line = `import ${Comp} from "@/components/ui/${Comp}";\n`;
    out = last ? out.slice(0, last.index + last[0].length) + "\n" + line.trimEnd() + out.slice(last.index + last[0].length) : line + out;
  }
  return { out, moved, skipped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dry = process.argv.includes("--dry");
  const args = process.argv.slice(2);
  const ti = args.indexOf("--tag");
  const tag = ti >= 0 ? args[ti + 1] : "select";
  if (!(tag in COMPONENTS)) throw new Error(`--tag must be one of ${Object.keys(COMPONENTS).join(", ")}`);
  const files = args.filter((a, i) => a !== "--dry" && a !== "--tag" && i !== ti + 1);
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    const { out, moved, skipped } = transform(src, /** @type {any} */ (tag));
    if (!dry && out !== src) writeFileSync(f, out);
    console.log(`${f}: moved ${moved}${skipped.length ? `, skipped (non-literal className) at line ${skipped.join(", ")}` : ""}`);
  }
}
