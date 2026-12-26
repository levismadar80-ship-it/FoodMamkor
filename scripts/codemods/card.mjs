#!/usr/bin/env node
// @ts-check
/**
 * card — move hand-written white boxes and card titles onto ui/Card and
 * ui/Heading (MEH-4467).
 *
 * Module:   scripts/codemods/card.mjs
 * Purpose:  A lowercase tag whose literal className is a white panel (white
 *           ground, border, rounded-lg or md, p-4 / p-5 / p-6) becomes
 *           `<Card as=… padding=…>`; an h2–h4 with a literal className in one of
 *           the known title sizes becomes `<Heading level=… size=…>`. Layout
 *           classes stay. Safe to run again: what is already moved is not seen.
 * Does NOT: touch a className built in code, an h1 (ui/PageTitle), a responsive,
 *           clamp() or 24px-and-up title (ui/SectionHeading, a person picks the
 *           role), a print or sr-only title, a panel with a status border, or
 *           components/ui. Those are printed as «left» with the reason.
 * Usage:    node scripts/codemods/card.mjs [--dry] <file>…   (paths from the repo root)
 * Related:  frontend/components/ui/Card.jsx, frontend/components/ui/Heading.jsx.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../frontend/package.json"));
const { parse } = require("@babel/parser");

const BOX_TAGS = new Set(["div", "section", "article", "li", "ul", "ol", "form", "details", "figure", "p"]);
const INK = /^text-(text|primary|primary-dark|fg-muted|muted|danger-\d+|white|background)(\/\d+)?$/;

/** @param {string} cls @returns {null | { attrs: string, keep: string } | { left: string }} */
export function boxLook(cls) {
  const t = cls.split(/\s+/).filter(Boolean);
  const drop = new Set(["border"]);
  const take = (/** @type {RegExp} */ re) => t.filter((x) => re.test(x)).map((x) => (drop.add(x), x));
  const ground = take(/^bg-surface(-card)?$/);
  const radius = take(/^rounded-(md|lg)$/);
  const pad = take(/^p-[456]$/);
  if (!ground.length || !radius.length || !pad.length || !t.includes("border")) return null;
  if (t.some((x) => /^(absolute|fixed)$/.test(x))) return null; // a popover
  const border = t.filter((x) => /^border-(?![xytbse]$|[xytbse]-)/.test(x));
  if (border.some((x) => !/^border-(border|primary)$/.test(x)) || !border.length) return { left: `border ${border.join(" ") || "colour set elsewhere"}` };
  border.forEach((x) => drop.add(x));
  let padding = { "p-4": "md", "p-5": "lg", "p-6": "xl" }[pad[0]];
  if (pad[0] === "p-4" && t.includes("md:p-6")) {
    padding = "wide";
    drop.add("md:p-6");
  }
  const attrs = [padding !== "md" && `padding="${padding}"`, border.includes("border-primary") && 'tone="highlight"'].filter(Boolean).join(" ");
  return { attrs, keep: t.filter((x) => !drop.has(x)).join(" ") };
}

/** @param {string} cls @returns {{ attrs: string, keep: string } | { left: string }} */
export function titleLook(cls) {
  const t = cls.split(/\s+/).filter(Boolean);
  if (t.some((x) => /^(sr-only|font-medium|font-normal|font-label-|uppercase|text-xs$)/.test(x) || /^print:/.test(x))) return { left: "not a card title" };
  if (t.some((x) => /:(text-(\d?xl|lg|base|sm|\[)|font-)/.test(x))) return { left: "responsive size" };
  if (!t.some((x) => /^font-(bold|semibold)$/.test(x))) return { left: "no weight" };
  const sizes = t.filter((x) => /^text-(xs|sm|base|lg|\d?xl|\[.*|headline-.*|body-.*|label-.*)$/.test(x));
  const step = { "text-sm": 5, "text-base": 4, "text-body-md": 4, "text-lg": 3, "text-body-lg": 3, "text-xl": 3 }[sizes[0] ?? "text-base"];
  if (sizes.length > 1 || !step) return { left: `size ${sizes.join(" ")}` };
  const keep = t.filter((x) => !sizes.includes(x) && !/^(font-(bold|semibold|headline-.*|body-.*|sans)|leading-(snug|tight)|text-text)$/.test(x));
  return { attrs: `size={${step}}`, keep: keep.join(" ") };
}

/** @param {any} node @param {(n:any, box:string)=>void} fn @param {string} [box] classes of the closest box that sets a text colour */
function walk(node, fn, box = "") {
  if (!node || typeof node.type !== "string") return;
  fn(node, box);
  const own = node.type === "JSXElement" ? node.openingElement.attributes.find((/** @type {any} */ a) => a.type === "JSXAttribute" && a.name.name === "className")?.value : null;
  if (own?.type === "StringLiteral" && own.value.split(/\s+/).some((/** @type {string} */ x) => INK.test(x))) box = own.value;
  for (const k of Object.keys(node)) {
    if (k === "loc" || k === "start" || k === "end") continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach((c) => walk(c, fn, box));
    else if (v && typeof v.type === "string") walk(v, fn, box);
  }
}

/** @param {string} src @returns {{ out: string, moved: number, left: string[] }} */
export function transform(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx", "typescript"] });
  /** @type {[number, number, string][]} */
  const edits = [];
  /** @type {string[]} */
  const left = [];
  const used = new Set();
  let moved = 0;
  walk(ast.program, (n, box) => {
    if (n.type !== "JSXElement") return;
    const open = n.openingElement;
    const tag = open.name.type === "JSXIdentifier" ? open.name.name : "";
    const isTitle = /^h[234]$/.test(tag);
    if (!isTitle && !BOX_TAGS.has(tag)) return;
    const cls = open.attributes.find((/** @type {any} */ a) => a.type === "JSXAttribute" && a.name.name === "className");
    if (cls?.value?.type !== "StringLiteral") {
      if (isTitle) left.push(`${open.loc.start.line} <${tag}> className is not a plain string`);
      return;
    }
    // ui/Heading writes its own ink, so a title that takes a light colour from its box would turn dark.
    if (isTitle && /(^|\s)text-(white|background)(\/|\s|$)/.test(box) && !cls.value.value.split(/\s+/).some((/** @type {string} */ x) => INK.test(x))) return void left.push(`${open.loc.start.line} <${tag}> takes its colour from the box around it`);
    const look = isTitle ? titleLook(cls.value.value) : boxLook(cls.value.value);
    if (!look) return;
    if ("left" in look) return void left.push(`${open.loc.start.line} <${tag}> ${look.left}`);
    const name = isTitle ? "Heading" : "Card";
    const head = isTitle ? `level={${tag[1]}}` : tag === "div" ? "" : `as="${tag}"`;
    edits.push([open.name.start, open.name.end, [name, head, look.attrs].filter(Boolean).join(" ")]);
    if (look.keep) edits.push([cls.value.start, cls.value.end, `"${look.keep}"`]);
    else edits.push([src.slice(0, cls.start).trimEnd().length, cls.end, ""]);
    if (n.closingElement) edits.push([n.closingElement.name.start, n.closingElement.name.end, name]);
    used.add(name);
    moved += 1;
  });
  let out = src;
  for (const [s, e, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + text + out.slice(e);
  const imports = ast.program.body.filter((/** @type {any} */ x) => x.type === "ImportDeclaration");
  for (const name of [...used].sort().reverse()) {
    const local = imports.find((/** @type {any} */ i) => i.specifiers.some((/** @type {any} */ s) => s.local.name === name));
    if (local) {
      if (!local.source.value.endsWith(`ui/${name}`)) throw new Error(`${name} is already another import (${local.source.value})`);
      continue;
    }
    // Next to a sibling ui/ import, so two PRs that add imports rarely meet.
    const at = imports.find((/** @type {any} */ i) => i.source.value.startsWith("@/components/ui/")) ?? imports.at(-1);
    const pos = at ? at.end : 0;
    out = `${out.slice(0, pos)}${at ? "\n" : ""}import ${name} from "@/components/ui/${name}";${at ? "" : "\n"}${out.slice(pos)}`;
  }
  return { out, moved, left };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  let total = 0;
  for (const f of args.filter((a) => a !== "--dry")) {
    if (/components\/ui\/|print-kit\/|\/dev\//.test(f)) continue;
    const src = readFileSync(f, "utf8");
    try {
      const { out, moved, left } = transform(src);
      total += moved;
      if (moved && !dry) writeFileSync(f, out);
      if (moved) console.log(`moved ${moved}  ${f}`);
      for (const l of left) console.log(`left  ${f}:${l}`);
    } catch (e) {
      console.log(`SKIP  ${f}: ${/** @type {Error} */ (e).message}`);
    }
  }
  console.log(`${dry ? "would move" : "moved"} ${total}`);
}
