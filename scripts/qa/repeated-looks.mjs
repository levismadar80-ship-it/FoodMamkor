#!/usr/bin/env node
// @ts-check
/**
 * repeated-looks — find a look that many files write by hand, before anyone
 * names it (MEH-4467).
 *
 * Module:   scripts/qa/repeated-looks.mjs
 * Purpose:  The lint rules know only the parts someone already listed (button,
 *           table, card). This lists the rest: for each element it reads the
 *           literal className, drops layout classes (margin, flex, width…), and
 *           counts how many files repeat the same look. A look in many files
 *           with no owner in components/ui is the next shared part to make.
 * Does NOT: judge. Not seen: a className kept in a constant or built in code
 *           beyond the fixed text of a template, and looks that differ by one
 *           class (they are counted as two).
 * Usage:    node scripts/qa/repeated-looks.mjs [--min-files 8] [--files] [--against <commit>]
 *           --against: only the boxes this branch writes by hand once more.
 * Runs:     on every pull request, scripts/checks/repeated-look-guard.sh (--against).
 * Related:  scripts/codemods/card.mjs, frontend/eslint-rules/design-system.mjs.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "../..");

// What makes a look: ground, border, corners, padding, type size and weight, ink, shadow.
const LOOK = /^(bg-|border$|border-|rounded|p-|px-|py-|text-(?!center|start|end|left|right|balance|pretty|wrap|nowrap|ellipsis)|font-|shadow|uppercase|tracking-|divide-)/;

/** @param {string} cls @returns {string} the look, sorted; "" when it is too small to be a part */
export function lookOf(cls) {
  const t = [...new Set(cls.split(/\s+/).filter((x) => LOOK.test(x)))].sort();
  return t.length >= 3 ? t.join(" ") : "";
}

// Read as text, not with a parser, so the guard runs it without installing anything.
const CLASS_NAME = /className=(?:"([^"]*)"|\{\s*(?:"([^"]*)"|'([^']*)'|`((?:[^`\\]|\\.)*)`)\s*\})/g;

/** @param {[string, string][]} sources [file, text] @returns {Map<string, { count: number, files: Set<string> }>} */
export function repeatedLooks(sources) {
  const looks = new Map();
  for (const [file, text] of sources) {
    for (const [, plain, double, single, template] of text.matchAll(CLASS_NAME)) {
      const look = lookOf(plain ?? double ?? single ?? template.replace(/\$\{[^}]*\}/g, " "));
      if (!look) continue;
      const row = looks.get(look) ?? { count: 0, files: new Set() };
      row.count += 1;
      row.files.add(file);
      looks.set(look, row);
    }
  }
  return looks;
}

/**
 * The boxes a change writes by hand once more: a file gained a look with a border,
 * and that look is now in `min` files. Text styles alone are too common to report.
 * @param {[string, string][]} now every file @param {[string, string][]} before the changed files as they were
 * @param {number} min @returns {{ look: string, added: string[], files: string[] }[]}
 */
export function writtenAgain(now, before, min) {
  const old = repeatedLooks(before);
  const allowed = new Set(now.filter(([, text]) => /look-ok: \S.{9,}/.test(text)).map(([f]) => f));
  const changed = new Set(before.map(([f]) => f));
  return [...repeatedLooks(now)]
    .filter(([look, r]) => r.files.size >= min && /(^| )border/.test(look))
    .map(([look, r]) => ({ look, files: [...r.files], added: [...r.files].filter((f) => changed.has(f) && !allowed.has(f) && !old.get(look)?.files.has(f)) }))
    .filter((row) => row.added.length > 0);
}

const SCREENS = ["frontend/app", "frontend/components"];
/** @param {string} f */
const isScreen = (f) => /\.(jsx?|tsx)$/.test(f) && !/components\/ui\/|\/dev\//.test(f);
/** @param {string[]} a */
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  /** @param {string} name */
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : "");
  const min = Number(option("--min-files") || 8);
  const against = option("--against");
  /** @type {[string, string][]} */
  const now = git("ls-files", ...SCREENS).split("\n").filter(isScreen).map((f) => [f, readFileSync(path.join(root, f), "utf8")]);
  if (now.length === 0) throw new Error(`Error: no screen files under ${SCREENS.join(", ")}: they moved, update SCREENS`);
  if (against) {
    // A renamed file is compared with its text under the old name.
    const rows = git("diff", "--name-status", "-M", against, "--", ...SCREENS).trim().split("\n").map((l) => l.split("\t"));
    /** @type {[string, string][]} */
    const before = rows.filter(([s, a, b]) => s && s !== "D" && isScreen(b ?? a)).map(([s, a, b]) => [b ?? a, s === "A" ? "" : git("show", `${against}:${a}`)]);
    for (const row of writtenAgain(now, before, min)) console.log(`${row.added[0]}: «${row.look}» is now in ${row.files.length} files, e.g. ${row.files.filter((f) => !row.added.includes(f)).slice(0, 2).join(", ") || row.added[1]}`);
  } else {
    const rows = [...repeatedLooks(now)].filter(([, r]) => r.files.size >= min).sort((a, b) => b[1].files.size - a[1].files.size);
    console.log(`${now.length} files read, ${rows.length} looks repeated in ${min}+ files`);
    for (const [look, r] of rows) {
      console.log(`${r.files.size} files, ${r.count} places  ${look}`);
      if (args.includes("--files")) for (const f of r.files) console.log(`    ${f}`);
    }
  }
}
