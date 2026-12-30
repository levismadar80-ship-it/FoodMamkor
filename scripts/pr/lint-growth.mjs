#!/usr/bin/env node
/**
 * Module:   lint-growth
 * Purpose:  Names the gated ESLint rules that waiting PRs raise. A PR that raises
 *           one passes only on room the total happens to have; two that use the
 *           same room failed a whole batch and three trains (29-30/12/2026).
 *           Browser specs are counted too, by e2e-self-skip-ratchet.mjs: one more
 *           condition each in two PRs failed two batches (30/12/2026). The third
 *           ratchet, e2e-playwright-lint, is at zero, so no room there to share.
 * Does NOT: decide or block. The ratchets themselves (scripts/checks/)
 *           do, on the joined tree; this only says it before the batch is built.
 *           It does not know how much room the committed total still has.
 * Related:  scripts/pr/next-prs.py runs it; the counting is the ratchet's own.
 * History:  MEH-4467
 *
 * A file version is read once: its counts are kept by content in
 * frontend/node_modules/.cache, so the first run takes minutes and the next seconds.
 *
 * Usage:  node scripts/pr/lint-growth.mjs <PR>=<commit> [<PR>=<commit> ...]
 *         node scripts/pr/lint-growth.mjs --self-test
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { aggregate as specRows } from "../checks/e2e-self-skip-ratchet.mjs";
import { SCAN_DIRS, isSource, rowsAt, totalsByRule } from "../checks/eslint-ratchet.mjs";

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), "../../frontend");
const CACHE = join(FRONTEND, "node_modules/.cache/lint-growth.json");
const SPEC = /^frontend\/e2e\/.*\.spec\.[cm]?[jt]sx?$/;
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });

/** {rule: how much the PR adds}, its own falls taken off. */
export function rises(before, after) {
  const was = totalsByRule(before);
  const now = totalsByRule(after);
  return new Map([...now].map(([rule, n]) => [rule, n - (was.get(rule) || 0)]).filter(([, n]) => n > 0));
}

/** One line per rule that is raised, the most raised first. */
export function raised(byPr) {
  const who = new Map();
  for (const [pr, rows] of byPr) for (const [rule, n] of rows) who.set(rule, [...(who.get(rule) || []), [pr, n]]);
  const sum = ([, prs]) => prs.reduce((all, [, n]) => all + n, 0);
  return [...who].sort((a, b) => sum(b) - sum(a) || a[0].localeCompare(b[0]))
    .map(([rule, prs]) => `${rule}: ${prs.map(([pr, n]) => `#${pr} (+${n})`).join(", ")}`);
}

/** What the browser specs' own ratchet counts in these files at `ref`. */
async function specRowsAt(ref, files) {
  process.chdir(FRONTEND);
  const { ESLint } = createRequire(join(FRONTEND, "package.json"))("eslint");
  const eslint = new ESLint({ cwd: FRONTEND, overrideConfigFile: "e2e/self-skip.eslint.config.mjs" });
  const code = new Map(files.map((file) => [join(FRONTEND, "..", file), git("show", `${ref}:${file}`)]));
  const results = [];
  for (const [filePath, text] of code) results.push(...await eslint.lintText(text, { filePath }));
  const unread = results.find((r) => r.messages.some((m) => m.fatal));
  if (unread) throw new Error(`could not parse ${unread.filePath} at ${ref}`);
  return specRows(results, (path) => code.get(path));
}

/** Each file by the ratchet that counts it. */
async function lintAt(ref, files) {
  const specs = files.filter((file) => SPEC.test(file));
  const rest = files.filter((file) => !SPEC.test(file));
  return new Map([...(rest.length ? await rowsAt(ref, rest) : []), ...(specs.length ? await specRowsAt(ref, specs) : [])]);
}

/** The counts of these files at `ref`, linting only versions not seen before. */
async function countsAt(ref, files, { rules, seen }) {
  if (!files.length) return new Map();
  const blobs = git("-c", "core.quotepath=off", "ls-tree", "--full-tree", "-r", ref, "--", ...files).trim().split("\n")
    .filter(Boolean).map((line) => ({ file: line.split("\t")[1], key: `${rules} ${line.split(/\s/)[2]} ${line.split("\t")[1]}` }));
  const fresh = blobs.filter(({ key }) => !seen[key]);
  const rows = fresh.length ? await lintAt(ref, fresh.map((b) => b.file)) : new Map();
  for (const { file, key } of fresh) seen[key] = [...rows].filter(([row]) => row.startsWith(`${file}\t`));
  return new Map(blobs.flatMap(({ key }) => seen[key]));
}

function openCache() {
  let seen = {};
  try { seen = JSON.parse(readFileSync(CACHE, "utf8")); } catch { /* the first run */ }
  // The rules themselves are part of the key: another rule set counts anew.
  const rules = git("rev-parse", "HEAD:frontend/eslint-rules", "HEAD:frontend/eslint.config.mjs", "HEAD:frontend/package-lock.json",
    "HEAD:scripts/checks/eslint-ratchet.mjs", "HEAD:scripts/checks/e2e-self-skip-ratchet.mjs", "HEAD:frontend/e2e/self-skip.eslint.config.mjs").split("\n").map((h) => h.slice(0, 7)).join("");
  return { rules, seen, save() { mkdirSync(dirname(CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify(seen)); } };
}

async function growthOf(commit, cache) {
  const base = git("merge-base", "origin/staging", commit).trim();
  const paths = SCAN_DIRS.map((d) => `:/frontend/${d}`);
  const files = git("-c", "core.quotepath=off", "diff", "--name-only", "--no-renames", base, commit, "--", ...paths, ":/frontend/e2e")
    .split("\n").filter((file) => file.startsWith("frontend/e2e/") ? SPEC.test(file) : isSource(file));
  return rises(await countsAt(base, files, cache), await countsAt(commit, files, cache));
}

function selfTest() {
  const rows = (pairs) => new Map(pairs);
  const one = rises(rows([["a\tr", 2], ["b\ts", 3]]), rows([["a\tr", 3], ["b\ts", 1], ["c\tt", 1]]));
  const moved = rises(rows([["a\tr", 1]]), rows([["b\tr", 1]]));
  const cases = [
    ["a rise and a new rule, not a fall", JSON.stringify([...one]), '[["r",1],["t",1]]'],
    ["a finding moved to another file is no rise", moved.size, 0],
    ["two PRs raise one rule, the most raised first", raised([[1, one], [2, rows([["t", 2]])]]).join(" | "), "t: #1 (+1), #2 (+2) | r: #1 (+1)"],
    ["no PR raises a rule", raised([[1, rows([])]]).length, 0],
  ];
  const bad = cases.filter(([, got, want]) => got !== want);
  for (const [name, got, want] of bad) console.log(`${name}: ${got}, expected ${want}`);
  if (!bad.length) console.log(`lint-growth self-test OK (${cases.length} cases)`);
  return bad.length ? 1 : 0;
}

const args = process.argv.slice(2);
if (args.includes("--self-test")) process.exit(selfTest());
const cache = openCache();
const byPr = [];
for (const arg of args) {
  const [pr, commit] = arg.split("=");
  byPr.push([pr, await growthOf(commit, cache)]);
  if (process.env.LINT_GROWTH_EACH) console.error(`#${pr}`, ...byPr.at(-1)[1]);
  cache.save();
}
for (const line of raised(byPr)) console.log(line);
