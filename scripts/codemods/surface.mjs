#!/usr/bin/env node
// @ts-check
/**
 * Module:   scripts/codemods/surface.mjs
 * Purpose:  A class string that draws a ground, a line and a corner by hand,
 *           wherever it stands (an attribute, a constant, a branch of a
 *           condition), becomes a call to surfaceLook (ui/surface-look.js) with
 *           the nearest names of its table. What is left is layout. Safe to run
 *           again: what moved is not seen.
 * Changes:  near shades become one (see GROUND and LINE below), a soft shadow
 *           under a framed box goes, and a small label gets one of three sizes.
 * Does NOT: touch a string whose ground, line or corner depends on a width or
 *           a state, or is chosen in code; a button or a link; what floats.
 *           Those are printed as «left» with the reason.
 * Usage:    node scripts/codemods/surface.mjs [--dry] [--left] [file…]   (from the repo root; no file = every screen)
 * Related:  scripts/qa/drawn-by-hand.mjs (the count) · scripts/codemods/box.mjs (a whole tag to <Box>; run it first)
 * History:  MEH-4821 (creation).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { kindOf, readScreens } from "../qa/drawn-by-hand.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "frontend/package.json"));
const { parse } = require("@babel/parser");
const traverseModule = require("@babel/traverse");
const traverse = traverseModule.default ?? traverseModule;

/** @type {[RegExp, string][]} */
const GROUND = [
  [/^bg-surface(-card)?(\/(40|95))?$/, "white"], [/^bg-background(\/90)?$|^bg-cream$/, "cream"], [/^bg-(background-alt|surface-muted|border)(\/60)?$/, "sand"],
  [/^bg-green-(50|100)$/, "green"], [/^bg-primary\/(5|10|15|25|\[0\.04\])$/, "tint"], [/^bg-(accent\/(5|10)|gold-on-dark\/(20|30))$/, "gold"],
  [/^bg-(primary|action-primary)$/, "solid"], [/^bg-warning-(50|100)$/, "warning"], [/^bg-(danger-(50|100)|error\/5)$/, "danger"],
];
/** @type {[RegExp, string][]} */
const LINE = [
  [/^border-border(-subtle)?$/, "plain"], [/^border-primary\/(15|20|30)$/, "green"], [/^border-primary$/, "strong"], [/^border-(accent(\/(30|40|50))?|gold-on-dark)$/, "gold"],
  [/^border-warning-(200|300)$/, "warning"], [/^border-(danger-200|error(\/30)?)$/, "danger"], [/^border-control$/, "control"],
];
/** @type {Record<string, string>} */
const CORNER = { "rounded": "field", "rounded-sm": "field", "rounded-md": "row", "rounded-lg": "card", "rounded-full": "round", "rounded-xl": "picture" };
/** @type {Record<string, string>} */
const OWN = { tint: "green", gold: "gold", warning: "warning", danger: "danger", solid: "none" };
const PAINT = /^(bg-(?!cover|center|contain|clip|no-repeat|transparent|none)|border(?:-(?!dashed|dotted|[xytblrse]$|[xytblrse]-|spacing|collapse)|$)|rounded|shadow(-sm)?$)/;
const STATE = /^(?:[\w-]+:|\[[^\]]+\]:)+/;

/** @param {[RegExp, string][]} table @param {string} word */
const nameOf = (table, word) => table.find(([re]) => re.test(word))?.[1];

/** @param {string[]} words @returns {{ call: string, keep: string[], label?: string } | string} the look, or why not */
export function lookOf(words) {
  const paint = words.filter((w) => PAINT.test(w));
  const stated = words.filter((w) => STATE.test(w) && PAINT.test(w.replace(STATE, "")) && !/^(group-)?(hover|focus|active|disabled|aria|data|print)/.test(w));
  if (stated.length) return `depends on a width: ${stated.join(" ")}`;
  const grounds = paint.filter((w) => w.startsWith("bg-"));
  const corners = paint.filter((w) => w.startsWith("rounded"));
  const colours = paint.filter((w) => /^border-/.test(w));
  const framed = paint.includes("border");
  if (grounds.length > 1 || corners.length !== 1 || colours.length > 1) return `more than one: ${paint.join(" ")}`;
  const ground = grounds.length ? nameOf(GROUND, grounds[0]) : "line";
  const line = framed ? (colours.length ? nameOf(LINE, colours[0]) : undefined) : "none";
  const corner = CORNER[corners[0]];
  if (!ground || !line || !corner) return `not in the table: ${paint.join(" ")}`;
  if (ground === "line" && line === "none") return "a corner alone";
  const args = [ground, corner];
  if (line !== (OWN[ground] ?? "plain")) args.push(line);
  let keep = words.filter((w) => !paint.includes(w) && !(ground === "solid" && /^text-(white|background|surface)$/.test(w)));
  /** @type {string | undefined} */
  let label;
  if (corner === "round" && !words.some((w) => /^(w|h|size|min-h|min-w|aspect)-/.test(w) || /^(absolute|block)$/.test(w)) && words.some((w) => /^px-/.test(w))) {
    label = words.includes("text-2xs") ? "xs" : words.includes("text-sm") || words.includes("py-1") ? "md" : "sm";
    keep = keep.filter((w) => !/^(inline-flex|inline-block|items-center|p[xy]-[\d.]+|p[se]-[\d.]+|text-(2xs|xs|sm|compact|base|lg)|font-(medium|semibold|bold|normal|label-md|body-md)|leading-none)$/.test(w));
  }
  return { call: `surfaceLook(${args.map((a) => `"${a}"`).join(", ")})`, keep, label };
}

/** @param {string} src @returns {{ out: string, moved: number, left: { line: number, why: string }[] }} */
export function transform(src) {
  const ast = parse(src, { sourceType: "module", plugins: ["jsx"] });
  /** @type {[number, number, string][]} */
  const edits = [];
  /** @type {{ line: number, why: string }[]} */
  const left = [];
  let moved = 0, labels = false;
  /** @param {any} p @param {string} text @param {string} tag */
  const visit = (p, text, tag) => {
    const words = text.split(/\s+/).filter(Boolean);
    if (!kindOf(words, tag)) return;
    if (/^(Pressable|IconButton|button|a|\w*Link|summary|FloatingShape|Button)$/.test(tag)) return void left.push({ line: p.node.loc.start.line, why: `pressed: ${tag}` });
    const look = lookOf(words);
    if (typeof look === "string") return void left.push({ line: p.node.loc.start.line, why: look });
    if (look.label) labels = true;
    const head = `\${${look.call}}${look.label ? ` \${LABEL.${look.label}}` : ""}`;
    const inAttr = p.parentPath.isJSXAttribute();
    if (p.isStringLiteral()) {
      const body = look.keep.length || look.label ? `\`${head}${look.keep.length ? ` ${look.keep.join(" ")}` : ""}\`` : look.call;
      edits.push([p.node.start, p.node.end, inAttr ? `{${body}}` : body]);
    } else {
      p.node.quasis.forEach((/** @type {any} */ q, /** @type {number} */ i) => {
        const kept = q.value.raw.split(/(\s+)/).filter((/** @type {string} */ w) => !w.trim() || look.keep.includes(w)).join("").replace(/\s+/g, " ");
        edits.push([q.start, q.end, i ? kept : `${head} ${kept.trimStart()}`.replace(/ $/, p.node.quasis.length > 1 ? " " : "")]);
      });
    }
    moved += 1;
  };
  /** The tag whose attribute holds this string, if any. @param {any} p */
  const tagOf = (p) => {
    const open = p.findParent((/** @type {any} */ x) => x.isJSXOpeningElement());
    return open?.node.name.name ?? open?.node.name.property?.name ?? "";
  };
  traverse(ast, {
    /** @param {any} p */
    StringLiteral(p) { if (!p.parentPath.isImportDeclaration()) visit(p, p.node.value, tagOf(p)); },
    /** @param {any} p */
    TemplateLiteral(p) {
      const text = p.node.quasis.map((/** @type {any} */ q) => q.value.raw).join(" ");
      const code = p.node.expressions.map((/** @type {any} */ e) => src.slice(e.start, e.end)).join(" ").split(/[\s"'`{}?:()]+/);
      if (code.some((/** @type {string} */ w) => PAINT.test(w) && !/^shadow/.test(w))) {
        if (kindOf([...text.split(/\s+/), ...code], tagOf(p))) left.push({ line: p.node.loc.start.line, why: "chosen in code" });
        return;
      }
      visit(p, text, tagOf(p));
    },
  });
  if (!moved) return { out: src, moved, left };
  let out = src;
  for (const [s, e, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, s) + text + out.slice(e);
  const names = ["surfaceLook", labels && "LABEL"].filter(Boolean);
  const imports = ast.program.body.filter((/** @type {any} */ x) => x.type === "ImportDeclaration");
  const own = imports.find((/** @type {any} */ i) => i.source.value.endsWith("ui/surface-look"));
  if (own) {
    const all = [...new Set([...own.specifiers.map((/** @type {any} */ s) => s.local.name), ...names])].sort();
    out = out.replace(src.slice(own.start, own.end), `import { ${all.join(", ")} } from "@/components/ui/surface-look";`);
  } else {
    const at = imports.find((/** @type {any} */ i) => i.source.value.startsWith("@/components/ui/")) ?? imports.at(-1);
    const line = `import { ${names.sort().join(", ")} } from "@/components/ui/surface-look";`;
    const after = at ? src.slice(at.start, at.end) : "";
    if (at) out = out.replace(after, `${after}\n${line}`);
    else {
      const d = ast.program.directives?.at(-1);
      const pos = d ? d.end : 0;
      out = `${out.slice(0, pos)}${pos ? "\n" : ""}${line}\n${out.slice(pos)}`;
    }
  }
  return { out, moved, left };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const named = args.filter((a) => !a.startsWith("--"));
  const files = named.length ? named.map((f) => ({ file: path.relative("frontend", f), source: readFileSync(f, "utf8") })) : readScreens();
  let total = 0, rest = 0;
  for (const { file, source } of files) {
    const { out, moved, left } = transform(source);
    total += moved;
    rest += left.length;
    if (moved && !args.includes("--dry")) writeFileSync(path.join(root, "frontend", file), out);
    if (args.includes("--left")) for (const l of left) console.log(`left  ${file}:${l.line}  ${l.why}`);
  }
  console.log(`${args.includes("--dry") ? "would move" : "moved"} ${total}, left ${rest}`);
}
