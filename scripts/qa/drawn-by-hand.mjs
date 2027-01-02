#!/usr/bin/env node
// @ts-check
/**
 * Module:   scripts/qa/drawn-by-hand.mjs
 * Purpose:  Find everything on a screen that draws its own surface (a ground, a
 *           frame, a corner or a shadow) and is not a shared part. The other
 *           checks each look for one thing somebody thought of: a button, a
 *           notice, a window. This one asks the opposite: it goes over every
 *           element of every screen file, and whatever is not a part of
 *           components/ui is listed, also when it has no name yet.
 * Touches:  reads frontend/app and frontend/components (not dev/, not ui/).
 *           `--write` rewrites scripts/checks/drawn-by-hand.tsv.
 * Does NOT: open a browser, say that a place is wrong (a product card draws
 *           itself and is right), or see a class that lib/ builds at run time.
 * Related:  frontend/__tests__/DrawnByHand.test.js (fails on a new one),
 *           scripts/qa/screen-twins.mjs (one thing drawn twice).
 * History:  MEH-4821 (Sapir 02/01/2027: how do I know you went over all of it).
 * Usage:    node scripts/qa/drawn-by-hand.mjs            how many, by kind
 *           node scripts/qa/drawn-by-hand.mjs --list     each with its line
 *           node scripts/qa/drawn-by-hand.mjs --write    bring the list up to date
 */
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readList, writeList } from "./screen-twins.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "frontend/package.json"));
const { parse } = require("@babel/parser");
const traverseModule = require("@babel/traverse");
const traverse = traverseModule.default ?? traverseModule;

export const LIST = path.join(root, "scripts/checks/drawn-by-hand.tsv");
export { readList };

/** What each kind is, and the part that already draws it. */
export const KINDS = {
  "pressed": "a button or a link with a ground or a frame: ui/Button, ui/IconButton, ui/MenuRow, ui/discovery-chip",
  "box": "a framed or tinted box: ui/Card, ui/Notice, ui/InlineMessage, ui/floating-panel",
  "label": "a small rounded label: ui/Badge, ui/StatePill",
  "circle": "a dot or a circle: ui/Avatar, a count",
  "shadow": "a shadow with no frame",
  "repaint": "a shared part given a ground or a line of its own: add a tone to the part",
};

/** Every class written under a node, without its width (md:) or state (hover:). @param {any} node @returns {string[]} */
function classesIn(node) {
  let text = "";
  (function walk(/** @type {any} */ n) {
    if (!n || typeof n !== "object") return;
    if (n.type === "StringLiteral") text += ` ${n.value}`;
    if (n.type === "TemplateElement") text += ` ${n.value.raw}`;
    for (const key of Object.keys(n)) {
      if (key === "loc" || key === "extra") continue;
      if (Array.isArray(n[key])) n[key].forEach(walk);
      else if (n[key]?.type) walk(n[key]);
    }
  })(node);
  return text.split(/\s+/).filter((c) => !/(^|:)(hover|focus|active|group|peer|disabled|aria|data|print|motion)[-\w[\]=/]*:/.test(c)).map((c) => c.replace(/^(?:[\w-]+:|\[[^\]]+\]:)+/, ""));
}

const PAINT = /^!?(bg-(?!transparent|none|cover|center|contain|clip|no-repeat|\[)|border-(?!dashed|separate|collapse|spacing|transparent|[xytbse0]\b)[a-z])/;
const PRESSED = /^(Pressable|button|a|\w*Link|summary|FloatingShape)$/;

/** @param {string[]} classes @param {string} [tag] @returns {keyof typeof KINDS | null} */
export function kindOf(classes, tag = "") {
  const has = (/** @type {RegExp} */ re) => classes.some((c) => re.test(c));
  const ground = has(/^bg-(?!transparent|none|cover|center|contain|clip)/);
  const line = has(/^border(-2)?$/);
  const corner = has(/^rounded(?!-none)/);
  const round = has(/^rounded-full$/);
  if (PRESSED.test(tag) && (ground || (line && corner))) return "pressed";
  if (corner && (ground || line)) {
    if (!round) return "box";
    return has(/^(w|h|size)-/) ? "circle" : "label";
  }
  return has(/^shadow(-(sm|md|lg|xl))?$/) ? "shadow" : null;
}

/** @typedef {{ kind: string, key: string, count: number, where: string[] }} Found */

/**
 * @param {string} file @param {string} source
 * @returns {{ elements: number, found: { kind: string, line: number }[] }}
 */
export function readFile(file, source) {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  // A part of components/ui whose look is its own. A bare control (Pressable, a link) has none.
  const shared = new Set(ast.program.body
    .filter((/** @type {any} */ n) => n.type === "ImportDeclaration" && /components\/ui\//.test(n.source.value))
    .flatMap((/** @type {any} */ n) => n.specifiers.map((/** @type {any} */ s) => s.local.name))
    .filter((/** @type {string} */ name) => !/^(Pressable|\w*Link|\w*Heading)$/.test(name)));
  let elements = 0;
  /** @type {{ kind: string, line: number }[]} */
  const found = [];
  traverse(ast, {
    /** @param {any} p */
    JSXOpeningElement(p) {
      elements += 1;
      const attr = p.node.attributes.find((/** @type {any} */ a) => a.type === "JSXAttribute" && /^(className|\w+ClassName)$/.test(a.name.name));
      const tag = p.node.name.name ?? p.node.name.property?.name;
      const kind = attr && (kindOf(classesIn(attr.value), tag) ?? (shared.has(tag) && classesIn(attr.value).some((c) => PAINT.test(c)) ? "repaint" : null));
      if (kind) found.push({ kind, line: p.node.loc.start.line });
    },
    // A look kept in a constant: const ROW = "rounded-lg border …".
    /** @param {any} p */
    VariableDeclarator(p) {
      const { init } = p.node;
      if (!init || !/^(StringLiteral|TemplateLiteral|ObjectExpression|ArrayExpression)$/.test(init.type)) return;
      const kind = kindOf(classesIn(init));
      if (kind) found.push({ kind, line: p.node.loc.start.line });
    },
  });
  return { elements, found };
}

/** @param {{ file: string, source: string }[]} sources */
export function findDrawn(sources) {
  /** @type {Map<string, Found>} */
  const rows = new Map();
  let elements = 0;
  for (const { file, source } of sources) {
    const read = readFile(file, source);
    elements += read.elements;
    for (const { kind, line } of read.found) {
      const row = rows.get(`${kind} ${file}`) ?? { kind, key: file, count: 0, where: [] };
      row.count += 1;
      row.where.push(`${file}:${line}`);
      rows.set(`${kind} ${file}`, row);
    }
  }
  const found = [...rows.values()].sort((a, b) => a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
  return { files: sources.length, elements, found };
}

/** Every file that draws a screen, the shared parts aside. @param {string} [frontend] */
export function readScreens(frontend = path.join(root, "frontend")) {
  return ["app", "components"]
    .flatMap((d) => readdirSync(path.join(frontend, d), { recursive: true }).map((f) => `${d}/${String(f).split(path.sep).join("/")}`))
    .filter((f) => /\.jsx?$/.test(f) && !/(^|\/)dev\//.test(f) && !f.startsWith("components/ui/"))
    .sort()
    .map((file) => ({ file, source: readFileSync(path.join(frontend, file), "utf8") }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { files, elements, found } = findDrawn(readScreens());
  if (process.argv.includes("--write")) writeList(LIST, found);
  if (process.argv.includes("--list")) for (const f of found) console.log(`${f.kind}  ${f.where.join("  ")}`);
  const sum = (/** @type {Found[]} */ rows) => rows.reduce((n, r) => n + r.count, 0);
  console.log(`${files} files, ${elements} elements read; ${sum(found)} draw a surface of their own, in ${new Set(found.map((f) => f.key)).size} files`);
  for (const [kind, use] of Object.entries(KINDS)) console.log(`  ${kind} ${sum(found.filter((f) => f.kind === kind))}: ${use}`);
}
