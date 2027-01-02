#!/usr/bin/env node
// @ts-check
/**
 * Module:   scripts/qa/similar-lists.mjs
 * Purpose:  Find a closed list (statuses, kinds, units, fields) that was typed
 *           a second time, in the site or the server, whatever it is called:
 *             same  another file holds exactly these values;
 *             near  another file holds them but for one or two, the worse case,
 *                   since nobody can tell whether the difference is meant.
 *           Read as a list: strings in [ ], a Set, a tuple, a Literal, an Enum,
 *           one key of a list of objects, and the keys of a constant's map.
 * Touches:  reads frontend/{app,components,lib,hooks} and backend/app.
 *           `--write` rewrites scripts/checks/similar-lists.tsv.
 * Does NOT: count a map with all the keys of a list (it says something about
 *           each value), lists under 4 values, the days of the week, two lists
 *           in one file, or a list built from another ([...OPEN, "x"]): that is
 *           the right way to differ. It cannot see two lists that mean the same
 *           in other values.
 * Related:  frontend/__tests__/SimilarLists.test.js (fails on a new one),
 *           scripts/qa/python_lists.py (reads the server),
 *           scripts/qa/screen-twins.mjs (the same for parts of a screen).
 * History:  MEH-4821 (Sapir 01/01/2027: nothing stopped a list from being typed
 *           again, and 63 of the server's lists stood in the site).
 * Usage:    node scripts/qa/similar-lists.mjs            list what is found
 *           node scripts/qa/similar-lists.mjs --write    drop rows that are gone,
 *                                                        add new ones with no reason
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeList } from "./screen-twins.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { parse } = createRequire(path.join(root, "frontend/package.json"))("@babel/parser");

export const LIST = path.join(root, "scripts/checks/similar-lists.tsv");

/** @typedef {{ file: string, line: number, name: string, map: boolean, values: string[] }} ListFound */
/** @typedef {{ kind: "same" | "near", key: string, count: number, where: string[] }} Similar */

const SHORTEST = 4; // three values («low», «medium», «high») meet by chance
const ALIKE = 0.75; // shared values out of all the values of both
const ROW_KEYS = ["value", "key", "id", "slug", "code", "href"];
const CONSTANT = /^[A-Z][A-Z0-9_]+$/;
const WEEK = /^(sun(day)?|ראשון|א)$/i; // the one list that never changes
const NUMBERED = /^[a-z]*\d+$/; // s1, s2: places in a text, not values

/** @param {any} node @returns {string | undefined} */
const textOf = (node) => (node?.type === "StringLiteral" ? node.value : undefined);

/** The strings of an array, or of one key of its objects, or the first of each pair. @param {any[]} items @returns {[string, (string | undefined)[]]} */
function arrayValues(items) {
  if (items.every((e) => e?.type === "ObjectExpression")) {
    for (const key of ROW_KEYS) {
      const column = items.map((e) => textOf(e.properties.find((/** @type {any} */ p) => p.key?.name === key)?.value));
      if (column.every(Boolean)) return [`.${key}`, column];
    }
  }
  if (items.every((e) => e?.type === "ArrayExpression")) return ["[0]", items.map((e) => textOf(e.elements[0]))];
  return ["", items.map(textOf)];
}

/** The lists of one file of the site. @param {string} file @param {string} source @returns {ListFound[]} */
export function readLists(file, source) {
  /** @type {ListFound[]} */
  const found = [];
  /** @param {any} node @param {string} name the variable it stands in @param {any} parent */
  const visit = (node, name, parent) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach((n) => visit(n, name, parent)); return; }
    const inside = node.type === "VariableDeclarator" && node.id.type === "Identifier" ? node.id.name : name;
    const line = node.loc?.start.line;
    /** @param {string} suffix @param {(string | undefined)[]} values @param {boolean} map */
    const add = (suffix, values, map) => {
      if (values.length > 0 && values.every((v) => v !== undefined)) found.push({ file, line, name: inside + suffix, map, values: /** @type {string[]} */ (values) });
    };
    // A list inside a list or an object is a row of it, not a list of its own.
    if (node.type === "ArrayExpression" && !/^(ArrayExpression|ObjectProperty)$/.test(parent?.type)) add(...arrayValues(node.elements), false);
    const whole = parent?.type === "VariableDeclarator" || parent?.callee?.property?.name === "freeze";
    if (node.type === "ObjectExpression" && whole && CONSTANT.test(inside)) {
      add("", node.properties.map((/** @type {any} */ p) => (p.computed ? undefined : p.key?.name ?? textOf(p.key))), true);
    }
    for (const k in node) if (k !== "loc") visit(node[k], inside, node);
  };
  visit(parse(source, { sourceType: "module", plugins: ["jsx"] }).program, "", null);
  return found;
}

/** Every list of the site and the server. @returns {ListFound[]} */
export function readRepo() {
  const files = execFileSync("git", ["ls-files", "-z", "-co", "--exclude-standard", "frontend/app", "frontend/components", "frontend/lib", "frontend/hooks", "backend/app"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 }).split("\0");
  const site = files.filter((f) => /\.jsx?$/.test(f) && !/\/(dev|generated|__tests__)\/|\.test\.|server-lists\.js$/.test(f));
  const server = execFileSync("python3", ["scripts/qa/python_lists.py"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26, input: files.filter((f) => f.endsWith(".py")).join("\n") });
  return [...site.flatMap((f) => readLists(f, readFileSync(path.join(root, f), "utf8"))), ...JSON.parse(server)];
}

/** Lists with a twin in another file. @param {ListFound[]} lists @returns {Similar[]} */
export function findSimilar(lists) {
  const all = lists
    .map((l) => ({ ...l, values: new Set(l.values) }))
    .filter((l) => l.values.size >= SHORTEST && ![...l.values].some((v) => WEEK.test(v)) && ![...l.values].every((v) => NUMBERED.test(v)));
  /** @type {Map<string, number[]>} */
  const holders = new Map();
  all.forEach((l, i) => l.values.forEach((v) => { if (!holders.has(v)) holders.set(v, []); holders.get(v)?.push(i); }));
  /** @type {Map<string, Similar & { lines: Set<number> }>} */
  const found = new Map();
  all.forEach((one, i) => {
    const shared = new Map();
    for (const v of one.values) for (const j of holders.get(v) ?? []) shared.set(j, (shared.get(j) ?? 0) + 1);
    for (const [j, same] of shared) {
      const other = all[j];
      const union = one.values.size + other.values.size - same;
      const exact = same === union;
      if (j === i || one.file === other.file || same / union < ALIKE || (exact && (one.map || other.map))) continue;
      const key = `${one.file} ${one.name || "(no name)"}`;
      const row = found.get(key) ?? { kind: "near", key, count: 0, where: [], lines: new Set() };
      if (exact) row.kind = "same";
      row.lines.add(one.line);
      row.count = row.lines.size;
      const extra = [...one.values].filter((v) => !other.values.has(v)).map((v) => `+${v}`);
      const missing = [...other.values].filter((v) => !one.values.has(v)).map((v) => `-${v}`);
      row.where.push([`${other.file}:${other.line} ${other.name}`.trim(), ...extra, ...missing].join(" "));
      found.set(key, row);
    }
  });
  return [...found.values()].map(({ lines: _lines, ...row }) => row).sort((a, b) => (a.key < b.key ? -1 : 1));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const similar = findSimilar(readRepo());
  if (process.argv.includes("--write")) writeList(LIST, similar);
  else for (const s of similar) console.log(`${s.kind}  ${s.key}  ${s.count}\n    ${s.where.join("\n    ")}`);
  for (const kind of ["same", "near"]) console.log(kind, similar.filter((s) => s.kind === kind).length);
}
