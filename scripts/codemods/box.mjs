#!/usr/bin/env node
// @ts-check
/**
 * Module:   scripts/codemods/box.mjs
 * Purpose:  A lowercase tag that draws one of the looks of ui/Box by hand (a
 *           ground of the page's, a plain frame or none, a corner of the scale)
 *           becomes <Box as=… tone=… corner=…>. What is left in className is
 *           layout. Safe to run again: what moved is not seen.
 * Changes:  `surface-card` becomes `surface` (one step of white, as in ui/Card),
 *           and the green box that stands out gets one green and one line.
 * Does NOT: touch a class built in code when the code
 *           part holds a ground, a frame or a corner; a box that floats over the
 *           page, has a shadow, or is a button or a link; or a state
 *           (hover:, focus-within:, md:) of any of them. Those are «left».
 * Usage:    node scripts/codemods/box.mjs [--dry] <file>…   (from the repo root)
 * Related:  frontend/components/ui/Box.jsx · scripts/codemods/card.mjs (the white panel; run it first).
 * History:  MEH-4821 (creation).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(path.join(path.dirname(fileURLToPath(import.meta.url)), "../../frontend/package.json"));
const { parse } = require("@babel/parser");
const traverseModule = require("@babel/traverse");
const traverse = traverseModule.default ?? traverseModule;

const TAGS = new Set(["div", "section", "article", "li", "ul", "ol", "dl", "form", "figure", "p", "span", "aside", "header", "fieldset", "pre", "blockquote", "label"]);
/** @type {Record<string, string>} */
const TONES = { "": "line", "bg-surface": "white", "bg-surface-card": "white", "bg-background": "cream", "bg-background-alt": "sand", "bg-green-50": "green" };
/** @type {Record<string, string>} */
const CORNERS = { "rounded-md": "row", "rounded-lg": "card", "rounded-sm": "field" };
/** Anything that paints, with or without a state in front. */
const PAINT = /^(?:[\w-]+:|\[[^\]]+\]:)*(bg-|border(?:-|$)|rounded|shadow|ring|divide-)/;
const FLOATS = /^(?:[\w-]+:)*(absolute|fixed|sticky)$/;

/** @param {string[]} paint every painting class of the tag @returns {"tint" | "gold" | null} */
function tinted(paint) {
  const [ground, line] = [paint.filter((x) => x.startsWith("bg-")), paint.filter((x) => /^border-/.test(x))];
  if (paint.length !== ground.length + line.length + 1 + (paint.includes("border") ? 1 : 0) || ground.length > 1 || line.length > 1) return null;
  const set = `${ground[0] ?? ""} ${line[0] ?? ""}`;
  if (/^(bg-primary\/(5|10|\[0\.04\])|bg-green-50|) border-primary\/(15|20|30)$/.test(set) || /^bg-primary\/(5|\[0\.04\]) $/.test(set)) return "tint";
  return /^bg-accent\/(5|10) border-accent\/30$/.test(set) ? "gold" : null;
}

/** @param {string} cls @returns {{ attrs: string[], keep: string[] } | null} */
export function boxLook(cls) {
  const t = cls.split(/\s+/).filter(Boolean);
  const paint = t.filter((x) => PAINT.test(x) && !/^divide-/.test(x));
  if (!paint.length || t.some((x) => FLOATS.test(x))) return null;
  const ground = paint.filter((x) => x in TONES);
  const corner = paint.filter((x) => x in CORNERS);
  // The box that stands out came in eleven mixes of a light green and a green line; it is one now.
  const stands = tinted(paint);
  if (stands && corner.length === 1) return { attrs: [`tone="${stands}"`, corner[0] !== "rounded-md" && `corner="${CORNERS[corner[0]]}"`, !paint.includes("border") && "bare"].filter((a) => typeof a === "string"), keep: t.filter((x) => !paint.includes(x)) };
  const line = paint.includes("border") && paint.includes("border-border");
  const used = [...ground, ...corner, ...(line ? ["border", "border-border"] : [])];
  if (corner.length !== 1 || ground.length > 1 || used.length !== paint.length || (!line && !ground.length)) return null;
  const tone = TONES[ground[0] ?? ""];
  const attrs = [tone !== "line" && `tone="${tone}"`, corner[0] !== "rounded-md" && `corner="${CORNERS[corner[0]]}"`, !line && "bare"].filter((a) => typeof a === "string");
  return { attrs, keep: t.filter((x) => !used.includes(x)) };
}

/** @param {string} src @returns {{ out: string, moved: number }} */
export function transform(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  /** @type {[number, number, string][]} */
  const edits = [];
  let moved = 0;
  traverse(ast, {
    /** @param {any} p */
    JSXElement(p) {
      const open = p.node.openingElement;
      const tag = open.name.type === "JSXIdentifier" ? open.name.name : "";
      if (!TAGS.has(tag)) return;
      const cls = open.attributes.find((/** @type {any} */ a) => a.type === "JSXAttribute" && a.name.name === "className");
      const value = cls?.value?.type === "JSXExpressionContainer" ? cls.value.expression : cls?.value;
      if (!value || open.attributes.some((/** @type {any} */ a) => a.type === "JSXAttribute" && /^(tone|corner|bare|as)$/.test(a.name.name))) return;
      let text;
      if (value.type === "StringLiteral") text = value.value;
      else if (value.type === "TemplateLiteral") {
        // Code between the words may hold layout, never a paint of its own, and must not be glued to a class.
        if (value.expressions.some((/** @type {any} */ e) => src.slice(e.start, e.end).split(/[\s"'`{}?:()]+/).some((w) => PAINT.test(w)) || /^[A-Z_]+$/.test(src.slice(e.start, e.end)))) return;
        if (value.expressions.some((/** @type {any} */ e) => e.type === "Identifier" || e.type === "MemberExpression" || e.type === "CallExpression")) return;
        text = value.quasis.map((/** @type {any} */ q) => q.value.raw).join(" ");
      } else return;
      const look = boxLook(text);
      if (!look) return;
      edits.push([open.name.start, open.name.end, ["Box", tag !== "div" && `as="${tag}"`, ...look.attrs].filter(Boolean).join(" ")]);
      if (value.type === "StringLiteral") {
        if (look.keep.length) edits.push([cls.value.start, cls.value.end, `"${look.keep.join(" ")}"`]);
        else edits.push([src.slice(0, cls.start).trimEnd().length, cls.end, ""]);
      } else {
        for (const q of value.quasis) {
          const words = q.value.raw.split(/(\s+)/).filter((/** @type {string} */ w) => !w.trim() || look.keep.includes(w)).join("").replace(/ {2,}/g, " ");
          edits.push([q.start, q.end, q === value.quasis[0] ? words.trimStart() : words]);
        }
      }
      if (p.node.closingElement) edits.push([p.node.closingElement.name.start, p.node.closingElement.name.end, "Box"]);
      moved += 1;
    },
  });
  if (!moved) return { out: src, moved };
  let out = src;
  for (const [s, e, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + text + out.slice(e);
  const imports = ast.program.body.filter((/** @type {any} */ x) => x.type === "ImportDeclaration");
  const has = imports.find((/** @type {any} */ i) => i.specifiers.some((/** @type {any} */ s) => s.local.name === "Box"));
  if (has && !has.source.value.endsWith("ui/Box")) throw new Error(`Box is already another import (${has.source.value})`);
  if (!has) {
    const at = imports.find((/** @type {any} */ i) => i.source.value.startsWith("@/components/ui/")) ?? imports.at(-1);
    const pos = at ? at.end : 0;
    out = `${out.slice(0, pos)}${at ? "\n" : ""}import Box from "@/components/ui/Box";${at ? "" : "\n"}${out.slice(pos)}`;
  }
  return { out, moved };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  let total = 0;
  for (const f of args.filter((a) => a !== "--dry")) {
    if (/components\/ui\/|\/dev\//.test(f)) continue;
    const src = readFileSync(f, "utf8");
    try {
      const { out, moved } = transform(src);
      total += moved;
      if (moved && !args.includes("--dry")) writeFileSync(f, out);
      if (moved) console.log(`moved ${moved}  ${f}`);
    } catch (e) {
      console.log(`SKIP  ${f}: ${/** @type {Error} */ (e).message}`);
    }
  }
  console.log(`${args.includes("--dry") ? "would move" : "moved"} ${total}`);
}
