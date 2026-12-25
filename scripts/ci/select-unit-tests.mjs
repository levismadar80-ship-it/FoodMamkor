#!/usr/bin/env node
/**
 * Module:   select-unit-tests
 * Purpose:  On a PR that waits for the merge queue, pick the vitest and pytest
 *           files its change can affect, so the PR runs those and the whole
 *           suite runs once, on the queue batch (MEH-4467). Anything it cannot
 *           map runs the whole suite.
 * Touches:  reads git (the diff and the base copy of the message files) and
 *           the test files. Writes nothing but its output.
 * Does NOT: run anything, or decide whether a stack runs at all (the paths
 *           filter in pr-checks.yml does). Nothing lands on its word: a batch,
 *           a release PR and a manual run never call it and run every test.
 * Related:  .github/workflows/pr-checks.yml (step «Which unit tests run») ·
 *           scripts/ci/e2e-select-specs.mjs (the same idea for Playwright) ·
 *           scripts/test_related.py (the same idea by hand, before a push) ·
 *           scripts/ci/__tests__/select-unit-tests.test.mjs
 * History:  MEH-4467 (creation). Measured 25/12/2026: 153 full vitest / pytest
 *           runs on PRs used 38% of all runner minutes and 6 of them failed,
 *           while every batch ran the same suites again.
 *
 * How a changed file maps to tests:
 *   frontend source → every vitest file whose import closure reaches it.
 *   frontend/messages/*.json → the vitest files that hold an old or a new
 *     wording, name the changed key, or go over the whole message file.
 *   a test file → itself. A test helper → the tests that import it.
 *   any file → the tests that name it by path or file name.
 *   always → the tests that walk the source tree (readdir, glob, rglob): they
 *     can fail on any change, and most of the six failures were theirs.
 *   backend code, migrations, shared pytest files, manifests, test configs,
 *     pr-checks.yml → the whole suite of that stack.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { changedKeys, flatten, reverseGraph } from "./e2e-select-specs.mjs";

const SRC_RE = /\.[cm]?[jt]sx?$/;
const VITEST_RE = /\.test\.[cm]?[jt]sx?$/;
const PYTEST_RE = /^tests\/(?:.*\/)?test_[^/]+\.py$/;
const MESSAGES_RE = /^frontend\/messages\/[a-z]+\.json$/;
const SRC_DIRS = ["app", "components", "hooks", "lib", "i18n", "types", "data", "__tests__", "emails"];
/** Over this share of a suite the selection is not worth it: run it all. */
export const FULL_SHARE = 0.6;
/** Test files per machine. The whole vitest suite is ~1,770 files on 6. */
const PER_SHARD = { vitest: 300, pytest: 150 };
const MAX_SHARDS = { vitest: 6, pytest: 3 };

const BOTH_FULL = [/^\.github\/workflows\/pr-checks\.yml$/, /^scripts\/ci\/(select-unit-tests|e2e-select-specs)\.mjs$/];
const VITEST_FULL = [
  /^(frontend\/)?package(-lock)?\.json$/,
  /^frontend\/[^/]+\.(json|[cm]?js|ts)$/,
  /^frontend\/(vitest|test)[^/]*\//,
  /^frontend\/__tests__\/(setup|_setup)[^/]*$/,
  /^scripts\/checks\/coverage-ratchet/,
];
const PYTEST_FULL = [
  /^backend\//,
  /^tests\/(?!(?:.*\/)?test_[^/]+\.py$).*\.(py|ini|toml|cfg)$/,
  /^(pytest\.ini|pyproject\.toml|conftest\.py|Dockerfile)$/,
];
/** A test that lists files instead of importing them. */
const VITEST_WALKS = /\breaddir(Sync)?\b|\bglob(Sync)?\b|\bgit\b[^\n]*ls-files|ts-check|\bwalk\w*\(/;
const PYTEST_WALKS = /\br?glob\(|\bos\.walk\b|\biterdir\(|\blistdir\(|ls-files/;

/** A test that goes over the whole message file, so any wording can fail it. */
const MESSAGES_IMPORT = /messages\/[a-z]+\.json|messages["'`]/;
const MESSAGES_WALK = /Object\.(entries|values|keys)\(|\bflatten\w*\(|JSON\.stringify\(|\.items\(\)|\.values\(\)|json\.dumps/;

const read = (repo, f) => readFileSync(path.join(repo, f), "utf8");

function walk(repo, dir, out = []) {
  const abs = path.join(repo, dir);
  if (!existsSync(abs)) return out;
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".next" || e.name === "__pycache__") continue;
    if (e.isDirectory()) walk(repo, `${dir}/${e.name}`, out);
    else out.push(`${dir}/${e.name}`);
  }
  return out;
}

function closure(start, rev) {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    for (const parent of rev.get(queue.pop()) || []) {
      if (!seen.has(parent)) {
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  return seen;
}

/** Can a test name this file? `page.jsx` and `index.js` name hundreds, so
 * those count only with their folder. */
export function namesOf(file) {
  const parts = file.split("/");
  const base = parts.at(-1);
  const common = /^(page|layout|route|index|loading|error|not-found|template|default|README|SKILL|CLAUDE)\./.test(base);
  // A test may build the path from pieces: join("[locale]", "layout.js").
  return common ? [parts.slice(-2).join("/"), `"${parts.at(-2)}", "${base}"`] : [base, base.replace(/\.[^.]+$/, "")].filter((n) => n.length > 5);
}

const ICU_WORD = /,\s*(plural|select|selectordinal|number|date|time)\b|^(zero|one|two|few|many|other|=\d+)$/;
/** The fixed parts of a wording: what a test would quote. */
export function wordingChunks(json) {
  let v;
  try {
    v = JSON.parse(json);
  } catch {
    return [];
  }
  return (typeof v === "string" ? v : JSON.stringify(v))
    .split(/\{\w+\}|<[^>]+>|[{}[\]"#]|\\n/) // {name}, tags, and the braces of a plural
    .map((s) => s.trim())
    .filter((s) => s.length >= 4 && !ICU_WORD.test(s));
}

/**
 * @param {object} o
 * @param {string} o.repo  repo root
 * @param {string[]} o.changed  repo-relative changed files
 * @param {(f: string) => string|null} o.baseText  a file's text at the PR base
 */
export function select({ repo, changed, baseText }) {
  const out = {
    vitest: { mode: "some", files: [], reasons: [] },
    pytest: { mode: "some", files: [], reasons: [] },
  };
  const full = (suite, why) => {
    out[suite].mode = "full";
    out[suite].files = [];
    out[suite].reasons.push(why);
  };
  for (const f of changed) {
    if (BOTH_FULL.some((re) => re.test(f))) {
      full("vitest", `${f}: decides what runs`);
      full("pytest", `${f}: decides what runs`);
    }
    if (VITEST_FULL.some((re) => re.test(f))) full("vitest", `${f}: every vitest file goes through it`);
    if (PYTEST_FULL.some((re) => re.test(f))) full("pytest", `${f}: backend code or shared test plumbing`);
  }

  const front = SRC_DIRS.flatMap((d) => walk(repo, `frontend/${d}`));
  const vitestAll = front.filter((f) => VITEST_RE.test(f));
  const pytestAll = walk(repo, "tests").filter((f) => PYTEST_RE.test(f));
  const suites = [
    ["vitest", vitestAll, VITEST_WALKS],
    ["pytest", pytestAll, PYTEST_WALKS],
  ];

  const picked = { vitest: new Set(), pytest: new Set() };
  const names = new Set();
  const wordings = new Set();
  let messagesChanged = false;
  const src = changed.filter((f) => f.startsWith("frontend/") && (SRC_RE.test(f) || f.endsWith(".json")) && !MESSAGES_RE.test(f) && !f.startsWith("frontend/e2e/"));
  if (out.vitest.mode !== "full" && src.length) {
    const rev = reverseGraph(repo, front.filter((f) => SRC_RE.test(f)));
    for (const f of src) for (const t of closure(f, rev)) if (VITEST_RE.test(t) && existsSync(path.join(repo, t))) picked.vitest.add(t);
  }
  for (const f of changed) {
    if (MESSAGES_RE.test(f)) {
      const before = baseText(f);
      const now = existsSync(path.join(repo, f)) ? read(repo, f) : null;
      const a = flatten(before ? JSON.parse(before) : {});
      const b = flatten(now ? JSON.parse(now) : {});
      for (const key of changedKeys(before, now)) {
        names.add(key);
        for (const v of [a.get(key), b.get(key)]) if (v) for (const c of wordingChunks(v)) wordings.add(c);
      }
      messagesChanged = true;
      continue;
    }
    if (PYTEST_RE.test(f) && existsSync(path.join(repo, f))) picked.pytest.add(f);
    for (const n of namesOf(f)) names.add(n);
  }

  const needles = [...names, ...wordings];
  for (const [suite, all, walks] of suites) {
    if (out[suite].mode === "full") continue;
    let walkers = 0;
    let named = 0;
    for (const t of all) {
      if (picked[suite].has(t)) continue;
      const text = read(repo, t);
      if (walks.test(text)) walkers += 1;
      else if (messagesChanged && MESSAGES_IMPORT.test(text) && MESSAGES_WALK.test(text)) walkers += 1;
      else if (needles.some((n) => text.includes(n))) named += 1;
      else continue;
      picked[suite].add(t);
    }
    out[suite].reasons.push(`${picked[suite].size} of ${all.length} files: ${walkers} walk the source, ${named} name a changed file, key or wording, the rest import one`);
    if (!all.length || !picked[suite].size) full(suite, "nothing was picked, which is not believable");
    else if (picked[suite].size > all.length * FULL_SHARE) full(suite, `over ${FULL_SHARE * 100}% of the suite`);
    else out[suite].files = [...picked[suite]].sort();
  }
  return out;
}

export function shardsFor(suite, sel) {
  const n = sel.mode === "full" ? MAX_SHARDS[suite] : Math.min(MAX_SHARDS[suite], Math.max(1, Math.ceil(sel.files.length / PER_SHARD[suite])));
  return Array.from({ length: n }, (_, i) => i + 1);
}

/** The lines pr-checks.yml puts in $GITHUB_OUTPUT. */
export function outputs(sel) {
  return ["vitest", "pytest"].flatMap((s) => [
    `${s}_mode=${sel[s].mode}`,
    `${s}_shards=${JSON.stringify(shardsFor(s, sel[s]))}`,
    `${s}_total=${shardsFor(s, sel[s]).length}`,
    `${s}_files=${sel[s].files.map((f) => (s === "vitest" ? f.replace(/^frontend\//, "") : f)).join(" ")}`,
  ]);
}

function main(argv) {
  const base = argv[argv.indexOf("--base") + 1];
  if (!argv.includes("--base") || !base) throw new Error("usage: select-unit-tests.mjs --base <commit>");
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 1 << 28 });
  const repo = git("rev-parse", "--show-toplevel").trim();
  // --no-renames: a renamed file counts under both its names.
  const changed = git("diff", "--name-only", "--no-renames", base, "HEAD").split("\n").filter(Boolean);
  if (!changed.length) throw new Error(`no changed file against ${base}`);
  const baseText = (f) => {
    try {
      return git("show", `${base}:${f}`);
    } catch {
      return null; // new in this PR
    }
  };
  const sel = select({ repo, changed, baseText });
  for (const s of ["vitest", "pytest"]) for (const r of sel[s].reasons) console.error(`${s}: ${sel[s].mode}: ${r}`);
  console.log(outputs(sel).join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
