#!/usr/bin/env node
// @ts-check
/**
 * external-link — move a hand-written <a> that leaves the site to
 * ui/ExternalLink (MEH-4467 debt sweep).
 *
 * Module:   scripts/codemods/external-link.mjs
 * Purpose:  The codemod half of «a component replacement ships a lint rule +
 *           a codemod» for `design-system/no-html-anchor`. It rewrites
 *           `<a href="mailto:…" target="_blank" rel="noopener noreferrer">`
 *           to `<ExternalLink href="mailto:…" newTab>`: `target="_blank"`
 *           becomes `newTab`, the rel tokens ExternalLink adds itself
 *           (noopener, noreferrer) are dropped and any other token (nofollow)
 *           is kept, className and every other attribute stay as they are.
 * Does NOT: move an in-page `#anchor` or a page of ours (`/…`): those print as
 *           skipped (an internal page is ui/Link). An anchor whose href is an
 *           expression moves only when it opens a new tab, or with `--expr`
 *           after a hand check that the value always leaves the site; one with
 *           a spread, a non-literal target, or no href is skipped.
 * Usage:    node scripts/codemods/external-link.mjs [--dry] [--expr] <file>…
 * Related:  frontend/components/ui/ExternalLink.jsx,
 *           frontend/eslint-rules/design-system.mjs (no-html-anchor).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../../frontend/package.json"));
const { parse } = require("@babel/parser");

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

/** The leading text of an href value, when it is written out. @param {any} v */
function literalStart(v) {
  if (!v) return null;
  if (v.type === "StringLiteral") return v.value;
  const e = v.expression;
  if (e && e.type === "StringLiteral") return e.value;
  if (e && e.type === "TemplateLiteral") return e.quasis[0].value.cooked;
  return null;
}

/** @param {string} lead */
export function leavesSite(lead) {
  return /^(https?:|mailto:|tel:|sms:|whatsapp:|waze:|geo:)/i.test(lead);
}

/** @param {any} attrs @param {string} name */
const attr = (attrs, name) => attrs.find((a) => a.type === "JSXAttribute" && a.name.name === name);

/**
 * @param {string} src
 * @param {{ expr?: boolean }} [opts]
 * @returns {{ out: string, moved: number[], skipped: { line: number, why: string }[] }}
 */
export function transform(src, opts = {}) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  /** @type {{start:number,end:number,text:string}[]} */
  const edits = [];
  /** @type {number[]} */
  const moved = [];
  /** @type {{ line: number, why: string }[]} */
  const skipped = [];
  walk(ast, (n) => {
    if (n.type !== "JSXElement" || n.openingElement.name.type !== "JSXIdentifier" || n.openingElement.name.name !== "a") return;
    const open = n.openingElement;
    const line = open.loc.start.line;
    const skip = (/** @type {string} */ why) => skipped.push({ line, why });
    if (open.attributes.some((a) => a.type === "JSXSpreadAttribute")) return skip("spread");
    const href = attr(open.attributes, "href");
    if (!href || !href.value) return skip("no href");
    const target = attr(open.attributes, "target");
    if (target && !(target.value && target.value.type === "StringLiteral" && target.value.value === "_blank")) return skip("target");
    const newTab = Boolean(target);
    const lead = literalStart(href.value);
    if (lead !== null && !leavesSite(lead)) return skip(lead.startsWith("#") ? "in-page" : "internal");
    if (lead === null && !newTab && !opts.expr) return skip("expression href (check by hand, then --expr)");
    edits.push({ start: open.name.start, end: open.name.end, text: "ExternalLink" });
    // `newTab` takes the place of `target="_blank"`, so the layout of the tag stays.
    if (target) edits.push({ start: target.start, end: target.end, text: "newTab" });
    const rel = attr(open.attributes, "rel");
    if (rel && newTab && rel.value && rel.value.type === "StringLiteral") {
      const rest = rel.value.value.split(/\s+/).filter((t) => t && t !== "noopener" && t !== "noreferrer");
      edits.push(rest.length ? { start: rel.value.start, end: rel.value.end, text: JSON.stringify(rest.join(" ")) } : { start: rel.start, end: rel.end, text: "" });
    }
    if (n.closingElement) edits.push({ start: n.closingElement.name.start, end: n.closingElement.name.end, text: "ExternalLink" });
    moved.push(line);
  });
  if (!moved.length) return { out: src, moved, skipped };
  for (const e of edits) {
    if (e.text === "") {
      let s = e.start;
      while (s > 0 && /[ \t]/.test(src[s - 1])) s--;
      // an attribute alone on its line: take its line break too
      if (src[s - 1] === "\n" && /^[ \t]*\n/.test(src.slice(e.end))) s--;
      e.start = s;
    }
  }
  edits.sort((a, b) => b.start - a.start);
  let out = src;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (!/from ["']@\/components\/ui\/ExternalLink["']/.test(out)) {
    const imports = [...out.matchAll(/^import[^;]*;[ \t]*$/gm)];
    const last = imports[imports.length - 1];
    const imp = `import ExternalLink from "@/components/ui/ExternalLink";`;
    out = last ? out.slice(0, last.index + last[0].length) + "\n" + imp + out.slice(last.index + last[0].length) : imp + "\n" + out;
  }
  return { out, moved, skipped };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dry = args.includes("--dry");
  const expr = args.includes("--expr");
  for (const f of args.filter((a) => !a.startsWith("--"))) {
    const src = readFileSync(f, "utf8");
    const { out, moved, skipped } = transform(src, { expr });
    if (!dry && out !== src) writeFileSync(f, out);
    const sk = skipped.map((s) => `${s.line} (${s.why})`).join(", ");
    console.log(`${f}: moved ${moved.length}${moved.length ? ` at ${moved.join(", ")}` : ""}${sk ? `; skipped ${sk}` : ""}`);
  }
}
