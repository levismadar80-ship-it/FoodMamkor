#!/usr/bin/env node
// @ts-check
/**
 * shared-parts — how much of every page is made of shared parts (MEH-4821,
 * asked by Sapir 01/01/2027 after Uber's «Base Counter»).
 *
 * Module:   scripts/qa/shared-parts.mjs
 * Purpose:  For each page it follows the imports and counts two things: uses of a
 *           shared part (components/ui, or an owner in one-owner-per-job.json) and
 *           buttons, links, fields, headings, tables and opening rows written by
 *           hand as HTML. Score = shared / (shared + by hand). The list of files
 *           at the end says where one fix lifts the most pages.
 * Does NOT: block. A new hand-written part already fails npm run lint:ratchet, per
 *           file, so a second limit here would be the same rule twice. Nor does it
 *           see a shared part used for the wrong job.
 * Usage:    node scripts/qa/shared-parts.mjs [--json] [--files 25]
 * Related:  scripts/qa/repeated-looks.mjs (looks nobody owns yet),
 *           scripts/qa/shared-parts-picture.mjs (the same, drawn on a screen).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { reverseGraph, sourceFiles } from "../ci/e2e-select-specs.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");
const HAND = /<(button|a|input|select|textarea|details|table|h1|h2|h3)(?=[\s>/])/g;
const IMPORT = /\bimport\s+([^'"`;]*?)\sfrom\s*["']([^"']+)["']/g;
// «<input» inside a text or a comment is not one: comments go first, and only .jsx/.tsx/.js with JSX is read.
const withoutComments = (/** @type {string} */ t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

/** @param {string} text @param {(spec: string) => boolean} isShared @returns {{ shared: number, hand: number }} */
export function countParts(text, isShared) {
  const code = withoutComments(text);
  const names = new Set();
  for (const [, clause, spec] of code.matchAll(IMPORT)) {
    if (!isShared(spec)) continue;
    for (const n of clause.replace(/[{}]/g, ",").split(",")) {
      const name = n.trim().split(/\s+as\s+/).pop() ?? "";
      if (/^[A-Z]/.test(name)) names.add(name);
    }
  }
  let shared = 0;
  for (const [, tag] of code.matchAll(/<([A-Z]\w*)(?=[\s>/])/g)) if (names.has(tag)) shared += 1;
  return { shared, hand: [...code.matchAll(HAND)].length };
}

/** @param {number} shared @param {number} hand */
export const score = (shared, hand) => (shared + hand === 0 ? 100 : Math.round((100 * shared) / (shared + hand)));

/** @param {string} repo @returns {{ files: string[], owners: Set<string>, isOwner: (f: string) => boolean }} */
function sources(repo) {
  const files = sourceFiles(repo).filter((f) => !/\/dev\//.test(f));
  const owners = new Set(JSON.parse(readFileSync(path.join(repo, "scripts/checks/one-owner-per-job.json"), "utf8")).jobs.map((/** @type {{owner: string}} */ j) => j.owner));
  return { files, owners, isOwner: (f) => f.startsWith("frontend/components/ui/") || owners.has(f) };
}

/** The components of the site by name: the shared ones, and all the others. @param {string} repo */
export function partNames(repo) {
  const { files, isOwner } = sources(repo);
  const shared = new Set(), own = new Set();
  for (const f of files) {
    if (!/^frontend\/(app|components)\//.test(f)) continue;
    for (const [, a, b] of readFileSync(path.join(repo, f), "utf8").matchAll(/\bfunction ([A-Z]\w*)|\bconst ([A-Z][a-z]\w*) = (?:forwardRef|memo|\()/g)) (isOwner(f) ? shared : own).add(a ?? b);
  }
  return { shared: [...shared], own: [...own].filter((n) => !shared.has(n)) };
}

/** @param {string} repo */
export function pageScores(repo) {
  const { files, owners, isOwner } = sources(repo);
  const ownerNames = new Set([...owners].map((f) => path.basename(String(f)).replace(/\.\w+$/, "")));
  const isShared = (/** @type {string} */ spec) => /components\/ui(\/|$)/.test(spec) || /^\.\.?\/(?:.*\/)?ui\//.test(spec) || ownerNames.has(spec.split("/").pop() ?? "");

  /** @type {Map<string, Set<string>>} what each file imports */
  const uses = new Map(files.map((f) => [f, new Set()]));
  for (const [dep, by] of reverseGraph(repo, files)) for (const f of by) uses.get(f)?.add(dep);

  const parts = new Map(files.filter((f) => /\.(jsx?|tsx)$/.test(f) && !isOwner(f)).map((f) => [f, countParts(readFileSync(path.join(repo, f), "utf8"), isShared)]));
  const pages = files.filter((f) => /^frontend\/app\/.*\/page\.(jsx?|tsx)$/.test(f)).map((page) => {
    const seen = new Set([page]);
    for (const f of seen) for (const dep of uses.get(f) ?? []) seen.add(dep);
    let shared = 0, hand = 0;
    for (const f of seen) { const p = parts.get(f); if (p) { shared += p.shared; hand += p.hand; } }
    const route = page.replace(/^frontend\/app(\/\[locale\])?/, "").replace(/\/page\.\w+$/, "").replace(/\/\([^)]+\)/g, "") || "/";
    return { route, shared, hand, score: score(shared, hand), files: seen };
  });
  const byFile = [...parts].filter(([, p]) => p.hand > 0)
    .map(([file, p]) => ({ file, hand: p.hand, pages: pages.filter((pg) => pg.files.has(file)).length }))
    .filter((r) => r.pages > 0).sort((a, b) => b.hand * b.pages - a.hand * a.pages);
  return { pages: pages.sort((a, b) => a.score - b.score || b.hand - a.hand), byFile };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const { pages, byFile } = pageScores(root);
  if (pages.length === 0) throw new Error("Error: no page.js found under frontend/app: the folders moved, update shared-parts.mjs");
  if (args.includes("--json")) {
    console.log(JSON.stringify({ pages: pages.map(({ files, ...p }) => p), byFile }, null, 1));
  } else {
    const n = args.includes("--files") ? Number(args[args.indexOf("--files") + 1]) : 25;
    for (const p of pages) console.log(`${String(p.score).padStart(3)}%  ${String(p.hand).padStart(3)} by hand, ${String(p.shared).padStart(3)} shared  ${p.route}`);
    console.log(`\nFiles whose hand-written parts show on the most pages:`);
    for (const r of byFile.slice(0, n)) console.log(`${String(r.hand).padStart(3)} by hand, on ${String(r.pages).padStart(3)} pages  ${r.file}`);
  }
}
