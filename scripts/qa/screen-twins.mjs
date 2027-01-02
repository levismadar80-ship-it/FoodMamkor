#!/usr/bin/env node
// @ts-check
/**
 * Module:   scripts/qa/screen-twins.mjs
 * Purpose:  Find a part of a screen that was built twice, without going by its
 *           name: a renamed copy is still found. Three ways to be a twin:
 *             block    two files draw the same block (the same tree and look);
 *             look     buttons or links that open with the same word («הערה
 *                      להזמנה», «הערה למוצר») and do not look the same;
 *             heading  two headings that say nearly the same («כך זה ייראה
 *                      ללקוחות», «ככה זה ייראה בחנות שלכם»).
 * Touches:  reads frontend/app, frontend/components and messages/he.json.
 *           `--write` rewrites scripts/checks/screen-twins.tsv.
 * Does NOT: open a browser: sizes come from classes and variants. It cannot see
 *           two parts that do one job with another build and other words.
 * Related:  frontend/__tests__/ScreenTwins.test.js (fails on a new twin),
 *           frontend/eslint-rules/design-system.mjs (looks written by hand),
 *           scripts/qa/repeated-looks.mjs (one box written in many files).
 * History:  MEH-4821 (Sapir 01/01/2027: two copies in one day passed every
 *           check, one of them by a rename).
 * Usage:    node scripts/qa/screen-twins.mjs            list what is found
 *           node scripts/qa/screen-twins.mjs --write    drop rows that are gone,
 *                                                       add new ones with no reason
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "frontend/package.json"));
const { parse } = require("@babel/parser");

export const LIST = path.join(root, "scripts/checks/screen-twins.tsv");

/** @typedef {{ kind: "block" | "look" | "heading", key: string, count: number, where: string[] }} Twin */

const CONTROL = /^(Button|ActionButton|AddButton|RowAction|Pressable|button|a|Link|ExternalLink|ButtonLink|FieldAction|BackLink)$/;
const HEADING = /^(Heading|SectionHeading|h[2-4]|legend)$/;
// Where a block stands is the screen's business, not its look.
const PLACE = /^-?(m|p|gap|space|w|h|min|max|order|col|row|shrink|grow|flex-1|self|ms|me|ps|pe)/;
const SCREEN = /^(sm|md|lg|xl|dark|print):/;
const TYPE = /^(text-|font-|bg-|border|rounded|underline|quiet)/;
const ALIGN = /^text-(start|end|center|link)$/;
const SIMILAR = 0.8;
const COMMON = 60; // a piece that stands in this many blocks says nothing
const RARE = 3;
const SMALL_WORDS = new Set(
  "זה זו זאת את של על עם או לא כן כל גם אם יש אין איך מה כך ככה שלכם שלך שלי שלנו עוד רק אז כי הוא היא אני אתם לכם לך אליכם".split(" "),
);

/** @param {any} node @param {(n: any) => void} visit */
function each(node, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) return node.forEach((n) => each(n, visit));
  visit(node);
  for (const k in node) if (k !== "loc") each(node[k], visit);
}

/** The nearest JSX elements under a node. @param {any} node @param {any[]} [out] @returns {any[]} */
function children(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) node.forEach((n) => children(n, out));
  else if (node.type === "JSXElement") out.push(node);
  else for (const k in node) if (k !== "loc" && k !== "openingElement") children(node[k], out);
  return out;
}

const nameOf = (/** @type {any} */ el) => el.openingElement.name.name || "";

/** A word without its first letter-prefix and its marks. @param {string} word */
const stem = (word) => word.replace(/[^\p{L}\p{N}]/gu, "").replace(/^[ולבהמשכ](?=.{3,})/, "");

/** @param {string} text */
const words = (text) => [
  ...new Set(
    text
      .replace(/\{[^}]*\}/g, " ")
      .split(/[\s\-–/]+/)
      .map(stem)
      .filter((w) => w.length > 1 && !SMALL_WORDS.has(w)),
  ),
];

/**
 * One file's blocks, controls and headings.
 * @param {string} file @param {string} source @param {any} messages
 */
export function readScreen(file, source, messages) {
  const ast = parse(source, { sourceType: "module", plugins: ["jsx"] });
  const icons = new Set();
  /** @type {Map<string, Set<string>>} */
  const spaces = new Map();
  each(ast.program, (n) => {
    if (n.type === "ImportDeclaration" && /phosphor/.test(n.source.value)) n.specifiers.forEach((/** @type {any} */ s) => icons.add(s.local.name));
    if (n.type !== "VariableDeclarator" || n.id?.type !== "Identifier") return;
    const call = n.init?.type === "AwaitExpression" ? n.init.argument : n.init;
    if (call?.type !== "CallExpression" || !/^(useTranslations|getTranslations)$/.test(call.callee.name)) return;
    const space = call.arguments[0]?.type === "StringLiteral" ? call.arguments[0].value : "";
    spaces.set(n.id.name, (spaces.get(n.id.name) ?? new Set()).add(space));
  });
  const every = new Set([...spaces.values()].flatMap((s) => [...s]));

  /** The Hebrew a node shows. `t` that came in as a prop is read in every space of the file. @param {any} node */
  const texts = (node) => {
    const out = new Set();
    each(node, (m) => {
      const key = m.type === "CallExpression" && m.arguments[0]?.type === "StringLiteral" ? m.arguments[0].value : null;
      if (key === null) return;
      for (const space of spaces.get(m.callee.name) ?? (m.callee.name === "t" ? every : [])) {
        const text = [space, key].filter(Boolean).join(".").split(".").reduce((o, k) => o?.[k], messages);
        if (typeof text === "string") out.add(text);
      }
    });
    return [...out];
  };
  const attr = (/** @type {any} */ el, /** @type {string} */ name) => {
    const a = el.openingElement.attributes.find((/** @type {any} */ x) => x.name?.name === name);
    if (!a?.value) return "";
    return a.value.type === "StringLiteral" ? a.value.value : source.slice(a.value.start, a.value.end);
  };
  const classes = (/** @type {any} */ el) => (attr(el, "className").match(/-?[a-z[][^\s"'`{}$]*/g) ?? []).map((c) => c.replace(SCREEN, ""));
  const hasIcon = (/** @type {any} */ el) => {
    let found = false;
    each(el, (m) => { if (m.type === "JSXElement" && icons.has(nameOf(m))) found = true; });
    return found;
  };

  /** @param {any} el @param {number} depth @returns {string[]} */
  const pieces = (el, depth) => {
    const name = nameOf(el);
    const tag = icons.has(name) ? "icon" : /^h[2-5]$/.test(name) ? "heading" : name;
    const look = classes(el).filter((c) => !PLACE.test(c)).sort().join(" ");
    return [`${depth} ${tag} ${look}`.trim(), ...children(el.children).flatMap((c) => pieces(c, depth + 1))];
  };

  /** @type {{ file: string, line: number, end: number, pieces: string[] }[]} */
  const blocks = [];
  /** @type {{ file: string, line: number, text: string, family: string, look: string }[]} */
  const controls = [];
  /** @type {{ file: string, line: number, text: string }[]} */
  const headings = [];
  each(ast.program, (el) => {
    if (el.type !== "JSXElement") return;
    const name = nameOf(el);
    const at = { file, line: el.loc.start.line };
    const own = pieces(el, 0);
    if (own.length >= 3 && own.length <= 14 && own.filter((p) => p.split(" ").length > 2).length >= 2) blocks.push({ ...at, end: el.loc.end.line, pieces: own });
    if (CONTROL.test(name)) {
      const look = classes(el).filter((c) => TYPE.test(c) && !ALIGN.test(c));
      const variant = attr(el, "variant");
      // Filled, outlined and plain are levels of importance, each with one look.
      const boxed = look.some((c) => /^(bg-|border|quiet)/.test(c));
      const family = /^(Button|ActionButton)$/.test(name) ? variant || "default" : boxed ? "box" : "text";
      const shown = [name, attr(el, "size"), ...look.sort(), hasIcon(el) ? "icon" : ""].filter(Boolean).join(" ");
      for (const text of texts(el.children)) if (text.split(/\s+/).length <= 6) controls.push({ ...at, text, family, look: shown });
    } else if (HEADING.test(name) || (/^(p|span|div)$/.test(name) && classes(el).some((c) => /^font-(medium|semibold|bold)$/.test(c)))) {
      if (children(el.children).some((c) => !icons.has(nameOf(c)))) return;
      for (const text of texts(el.children)) if (text.split(/\s+/).length <= 8) headings.push({ ...at, text });
    }
  });
  return { blocks, controls, headings };
}

/** @param {string[]} a @param {string[]} b */
function likeness(a, b) {
  const left = new Map();
  for (const x of a) left.set(x, (left.get(x) ?? 0) + 1);
  let same = 0;
  for (const x of b) if (left.get(x)) { same += 1; left.set(x, left.get(x) - 1); }
  return same / (a.length + b.length - same);
}

const spot = (/** @type {{ file: string, line: number }} */ x) => `${x.file}:${x.line}`;

/** Two files that draw the same block. @param {ReturnType<typeof readScreen>["blocks"]} blocks @returns {Twin[]} */
function blockTwins(blocks) {
  /** @type {Map<string, number[]>} */
  const by = new Map();
  blocks.forEach((b, i) => new Set(b.pieces).forEach((p) => by.set(p, [...(by.get(p) ?? []), i])));
  const seen = new Set();
  /** @type {[any, any][]} */
  const pairs = [];
  for (const list of by.values()) {
    if (list.length >= COMMON) continue;
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const [one, two] = [blocks[list[a]], blocks[list[b]]];
      const id = `${list[a]}-${list[b]}`;
      if (one.file === two.file || seen.has(id)) continue;
      seen.add(id);
      if (likeness(one.pieces, two.pieces) >= SIMILAR) pairs.push(one.file < two.file ? [one, two] : [two, one]);
    }
  }
  pairs.sort((x, y) => y[0].pieces.length - x[0].pieces.length);
  /** @type {Map<string, [any, any][]>} */
  const files = new Map();
  for (const pair of pairs) {
    const key = `${pair[0].file} = ${pair[1].file}`;
    const kept = files.get(key) ?? [];
    // A pair inside a bigger pair is the same find.
    const inside = kept.some((k) => k.every((side, i) => side.line <= pair[i].line && side.end >= pair[i].end));
    if (!inside) files.set(key, [...kept, pair]);
  }
  return [...files].map(([key, found]) => ({ kind: "block", key, count: found.length, where: found.map(([a, b]) => `${spot(a)} and ${spot(b)}`) }));
}

/** One opening word, one level, more than one look. @param {ReturnType<typeof readScreen>["controls"]} controls @returns {Twin[]} */
function lookTwins(controls) {
  /** @type {Map<string, Map<string, string>>} */
  const by = new Map();
  for (const c of controls) {
    const word = (c.text.replace(/^[^\p{L}{]+/u, "").split(/\s+/)[0] ?? "").replace(/[^\p{L}\p{N}]/gu, "");
    if (word.length < 2 || c.text.startsWith("{")) continue;
    const key = `${word} (${c.family})`;
    const looks = by.get(key) ?? new Map();
    if (!looks.has(c.look)) looks.set(c.look, `${spot(c)} "${c.text}" [${c.look}]`);
    by.set(key, looks);
  }
  return [...by].filter(([, looks]) => looks.size > 1).map(([key, looks]) => ({ kind: "look", key, count: looks.size, where: [...looks.values()] }));
}

/** Two headings that share the word few others use. @param {ReturnType<typeof readScreen>["headings"]} headings @returns {Twin[]} */
function headingTwins(headings) {
  /** @type {Map<string, { files: Set<string>, at: string, words: string[] }>} */
  const by = new Map();
  for (const h of headings) {
    const one = by.get(h.text) ?? { files: new Set(), at: spot(h), words: words(h.text) };
    one.files.add(h.file);
    by.set(h.text, one);
  }
  const all = [...by];
  const uses = new Map();
  for (const [, h] of all) for (const w of h.words) uses.set(w, (uses.get(w) ?? 0) + 1);
  /** @type {Twin[]} */
  const out = [];
  all.forEach(([text, a], i) => {
    for (const [other, b] of all.slice(i + 1)) {
      const shared = a.words.filter((w) => b.words.includes(w));
      if (!shared.some((w) => uses.get(w) <= RARE)) continue;
      if (shared.length / Math.max(a.words.length, b.words.length) < 0.5) continue;
      if ([...b.files].every((f) => a.files.has(f))) continue;
      out.push({ kind: "heading", key: [text, other].sort().join(" = "), count: 1, where: [`${a.at} and ${b.at}`] });
    }
  });
  return out;
}

/** @param {ReturnType<typeof readScreen>[]} screens @returns {Twin[]} */
export const findTwins = (screens) => [
  ...blockTwins(screens.flatMap((s) => s.blocks)),
  ...lookTwins(screens.flatMap((s) => s.controls)),
  ...headingTwins(screens.flatMap((s) => s.headings)),
].sort((a, b) => a.kind.localeCompare(b.kind) || (a.key < b.key ? -1 : 1));

/** @param {string} dir @returns {string[]} */
const jsx = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) return e.name === "dev" ? [] : jsx(p);
  return /\.jsx?$/.test(e.name) ? [p] : [];
});

/** Every screen of the site. @param {string} [frontend] */
export function readSite(frontend = path.join(root, "frontend")) {
  const messages = JSON.parse(readFileSync(path.join(frontend, "messages/he.json"), "utf8"));
  return ["app", "components"]
    .flatMap((d) => jsx(path.join(frontend, d)))
    .map((f) => readScreen(path.relative(frontend, f).split(path.sep).join("/"), readFileSync(f, "utf8"), messages));
}

/** kind, key, how many, reason. @param {string} text */
export const readList = (text) => text.split("\n").filter((l) => l && !l.startsWith("#")).map((l) => {
  const [kind, key, count, reason = ""] = l.split("\t");
  return { kind, key, count: Number(count), reason: reason.trim() };
});

/**
 * Rewrites a list of known finds: gone rows go, a new or grown one has no reason yet.
 * @param {string} file @param {{ kind: string, key: string, count: number }[]} found
 */
export function writeList(file, found) {
  const text = readFileSync(file, "utf8");
  const old = new Map(readList(text).map((r) => [`${r.kind}\t${r.key}`, r]));
  const head = text.split("\n").filter((l) => l.startsWith("#"));
  const rows = found.map((t) => {
    const before = old.get(`${t.kind}\t${t.key}`);
    return [t.kind, t.key, t.count, before && t.count <= before.count ? before.reason : ""].join("\t");
  });
  writeFileSync(file, `${[...head, ...rows].join("\n")}\n`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const twins = findTwins(readSite());
  if (process.argv.includes("--write")) writeList(LIST, twins);
  else for (const t of twins) console.log(`${t.kind}  ${t.key}  ${t.count}\n    ${t.where.join("\n    ")}`);
  for (const kind of ["block", "look", "heading"]) console.log(kind, twins.filter((t) => t.kind === kind).length);
}
