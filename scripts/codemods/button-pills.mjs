#!/usr/bin/env node
// @ts-check
/**
 * button-pills — move a hand-styled pill <button> onto ui/Button (MEH-4467).
 *
 * Module:   scripts/codemods/button-pills.mjs
 * Purpose:  The second half of the button codemod (button.mjs leaves pills
 *           raw). A <button> whose literal className is a filled primary,
 *           danger or outlined pill becomes
 *           `<Button variant=… size=…>`, keeping only layout classes (width,
 *           flex, margins, shadow). Visible on purpose: the pill takes
 *           Button's height (44px floor), padding, weight and hover.
 * Does NOT: touch a className that is not a plain string literal, an icon-only
 *           round button (no text), or a neutral bordered chip (no Button
 *           variant matches it). Those stay raw and the lint count shows them.
 * Usage:    node scripts/codemods/button-pills.mjs [--dry] <file>…
 * Related:  scripts/codemods/button.mjs, frontend/components/ui/Button.jsx.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../frontend/package.json"));
const { parse } = require("@babel/parser");

const LAYOUT = /^((sm|md|lg):)?(w-full|w-auto|flex-1|shrink-0|self-[a-z]+|m[tbse]?-[0-9.]+|m[xy]-[0-9.]+|max-w-[a-z0-9]+|pointer-events-auto|shadow(-[a-z]+)?|mx-auto)$/;

/** @param {string} c @returns {null | { variant: string, size: string, keep: string }} */
export function pillLook(c) {
  const t = c.split(/\s+/).filter(Boolean);
  if (!t.includes("rounded-full") && !t.some((x) => /^bg-danger-[56]00$/.test(x))) return null;
  let variant = null;
  if (t.includes("text-white") && t.some((x) => /^bg-(primary|action-primary|primary-dark)$/.test(x))) variant = "primary";
  else if (t.includes("text-white") && t.some((x) => /^bg-danger-[56]00$/.test(x))) variant = "danger";
  else if (t.includes("border-primary") && t.includes("text-primary")) variant = "outlined";
  if (!variant) return null;
  const size = t.some((x) => /^(text-xs|text-sm)$/.test(x)) ? "sm" : "md";
  return { variant, size, keep: t.filter((x) => LAYOUT.test(x)).join(" ") };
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

/** @param {any} open @param {string} name */
const attrOf = (open, name) => open.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === name);

/** @param {any} n — has visible text, not only an icon */
const hasText = (n) => n.children.some((c) => (c.type === "JSXText" && c.value.trim()) || c.type === "JSXExpressionContainer");

/** @param {string} src */
export function transform(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  /** @type {{start:number,end:number,text:string}[]} */
  const edits = [];
  let moved = 0;
  walk(ast, (n) => {
    if (n.type !== "JSXElement") return;
    const open = n.openingElement;
    if (open.name.type !== "JSXIdentifier" || open.name.name !== "button" || !hasText(n)) return;
    const cn = attrOf(open, "className");
    if (!cn || !cn.value || cn.value.type !== "StringLiteral") return;
    const look = pillLook(cn.value.value);
    if (!look) return;
    let head = `Button variant="${look.variant}" size="${look.size}"`;
    if (!attrOf(open, "type") && !attrOf(open, "onClick")) head += ' type="submit"';
    edits.push({ start: open.name.start, end: open.name.end, text: head });
    if (look.keep) edits.push({ start: cn.value.start, end: cn.value.end, text: JSON.stringify(look.keep) });
    else {
      let s = cn.start;
      while (s > 0 && /\s/.test(src[s - 1])) s--;
      edits.push({ start: s, end: cn.end, text: "" });
    }
    if (n.closingElement) edits.push({ start: n.closingElement.name.start, end: n.closingElement.name.end, text: "Button" });
    moved++;
  });
  if (!moved) return { out: src, moved };
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (!/from ["']@\/components\/ui\/Button["']/.test(out)) {
    const imports = [...out.matchAll(/^import[^;]*;[ \t]*$/gm)];
    const last = imports[imports.length - 1];
    const line = 'import Button from "@/components/ui/Button";';
    out = last ? out.slice(0, last.index + last[0].length) + "\n" + line + out.slice(last.index + last[0].length) : line + "\n" + out;
  }
  return { out, moved };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const dry = process.argv.includes("--dry");
  for (const f of process.argv.slice(2).filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(f, "utf8");
    const { out, moved } = transform(src);
    if (!dry && out !== src) writeFileSync(f, out);
    console.log(`${f}\t${moved}`);
  }
}
