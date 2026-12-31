#!/usr/bin/env node
/**
 * Purpose:  Fail when a gated ESLint rule has more findings than its frozen
 *           baseline; the counts may only go down (MEH-3160).
 *
 * eslint-ratchet — ESLint warnings that can only go down (MEH-3160).
 *
 * WHY THIS EXISTS
 * ---------------
 * `frontend/eslint.config.mjs` downgrades every plugin rule to "warn"
 * (MEH-443, "until the refactors ship + a 30-day soak"). A warning that never
 * blocks is a line in a log nobody reads: on 14/11/2026 the tree carried
 * 17,440 of them and the owner learned about the oversized files by asking.
 * Same remedy as the Knip gate next door (lint-ratchet.mjs, MEH-1868): freeze
 * today's counts, allow what is already there, block only what is NEW.
 *
 * WHAT IT GATES — AND WHAT IT DELIBERATELY DOES NOT
 * -------------------------------------------------
 * Product code (`app/`, `components/`, `lib/`) and, since MEH-4467, the unit
 * tests (`__tests__/`), and only the rules in
 * GATED below: the ones whose finding is a likely bug or a bypass of a repo
 * rule (the repo's own `no-restricted-syntax` selectors, React hooks,
 * `eqeqeq`, Next's rules, dead stores / unused code, unsafe regex, eval).
 * Style rules (`id-length`, `no-magic-numbers`, most of `unicorn/*`) and the
 * size rules stay warnings: gating 137 rules would fail every new test file
 * on a two-letter variable, and a gate like that gets routed around. File
 * size has its own owner (file-size-ratchet.sh).
 *
 * HOW HARD A FUNCTION IS TO READ IS COUNTED IN POINTS, NOT FINDINGS
 * -----------------------------------------------------------------
 * `sonarjs/cognitive-complexity` (already on, at its default of 15) gives each
 * function a score. Counting findings would miss a function that goes from 16
 * to 60, and would punish splitting one bad function into two milder ones. So
 * its row holds the points ABOVE 15, summed: any added branch in a function
 * that is already too complex raises the number, and any split lowers it.
 * Product code only (`hooks/` included, `__tests__/` not). ESLint's own
 * `complexity` rule stays a warning: it also counts `?.`, `??` and `&&` in JSX,
 * so it scores a long flat component as if it were tangled (532 functions over
 * its limit against 96 here, measured 23/12/2026). A rise warns until
 * COMPLEXITY_BLOCK_FROM and fails from that day.
 * A rise over the committed baseline is not yet this change's fault: staging may
 * have risen while the rule only warned. So for this rule the files the change
 * touches are linted again as they were before it, and only points the change
 * itself added are a rise. No version to compare with: the baseline decides.
 *
 * THE GATE IS THE PER-RULE TOTAL; (file, rule) IS THE DIAGNOSTIC
 * --------------------------------------------------------------
 * A baseline keyed only by file breaks on every move or split: the count
 * leaves one path and "appears" at another. So the pass/fail question is
 * asked per rule across the whole scanned tree — the total may not rise —
 * and the per-file rows exist to NAME where it rose. Moving code between
 * files therefore passes, with a note that the baseline rows are stale.
 *
 * A NULL RESULT IS NOT A PASS
 * ---------------------------
 * "0 findings" is also what a dead ESLint prints. Every real run first lints
 * ONE real file that the baseline says carries a gated finding and requires
 * ESLint to report it (the control). If the control is silent, the run fails
 * and says every zero in it is void. The complexity rule has a control of its
 * own: its rows are product files, and the first rows of the baseline are tests.
 *
 * ROOM UNDER THE BASELINE IS NOT FREE (MEH-4467, Sapir 31/12/2026)
 * ----------------------------------------------------------------
 * When a PR removes findings and leaves the baseline, the next PRs may each add
 * one and pass; the batch that joins them fails. 41 of the 43 failures of this
 * job in 20-31/12 were on joined branches. So the files a change touches are
 * also compared with themselves before it, and a finding it adds counts even
 * when the total still fits.
 *
 * USAGE (from anywhere; it locates frontend/ itself)
 *   node scripts/checks/eslint-ratchet.mjs                    # compare; exit 1 if a gated total rose
 *   node scripts/checks/eslint-ratchet.mjs --update-baseline  # rewrite rows (refuses a higher total)
 *   node scripts/checks/eslint-ratchet.mjs --update-baseline --allow-increase
 *   node scripts/checks/eslint-ratchet.mjs --self-test        # comparator cases + the control
 *   node scripts/checks/eslint-ratchet.mjs --eslint-json <p>  # compare a captured `eslint -f json`
 *
 * Runs inside `npm run lint:ratchet` (the Frontend Knip job). Not a .sh on
 * purpose: run-all.sh auto-discovers *.sh and the Repo guards job has no
 * node_modules (same reason as lint-ratchet.mjs).
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const FRONTEND_DIR = join(REPO_ROOT, "frontend");
const BASELINE_PATH = join(HERE, "eslint-ratchet-baseline.tsv");
// __tests__ joined on 15/12/2026 (MEH-4467) for the testing-library / vitest rules.
const SCAN_DIRS = ["app", "components", "lib", "hooks", "__tests__"];
const MAX_BUFFER = 512 * 1024 * 1024;

/** Exact rule ids, or a `prefix/` that gates every rule of that plugin. */
const GATED = [
  "no-restricted-syntax",
  "eqeqeq",
  "react-hooks/",
  "@next/next/",
  "sonarjs/no-dead-store",
  "sonarjs/no-unused-vars",
  "sonarjs/unused-import",
  "sonarjs/no-unused-collection",
  "sonarjs/no-identical-functions",
  "sonarjs/no-duplicated-branches",
  "sonarjs/super-linear-regex",
  "sonarjs/code-eval",
  "security/detect-unsafe-regex",
  "security/detect-eval-with-expression",
  // MEH-3829 (parent MEH-3826): a hand-written basic element outside
  // components/ui/, and the jsx-a11y recommended set. Born at today's counts.
  "design-system/",
  "jsx-a11y/",
  // MEH-4133: ref= on a component that does not forwardRef (React 18 tests vs
  // React 19 site, MEH-4129).
  "react-runtime/",
  // MEH-4100: the clock read while a public client component renders. Born at 0.
  "clock/",
  // MEH-4467: a direction pinned to rtl on a public screen. Born at 0.
  "page-direction/",
  "language-table/",
  // MEH-4467: a second file doing a job one file owns (one-owner-per-job.json).
  "one-owner/",
  // MEH-4467 (Sapir 15/12/2026): test quality. Born at today's counts,
  // scanned under __tests__/.
  "testing-library/",
  "vitest/",
  "structural/",
  // MEH-4467 (Sapir 23/12/2026): counted in points over the limit, see above.
  "sonarjs/cognitive-complexity",
];

const COMPLEXITY_RULE = "sonarjs/cognitive-complexity";
const COMPLEXITY_BLOCK_FROM = "2026-12-30";

/** Points a finding adds to its row: 1, or how far a function is over the complexity limit. */
export function weight({ ruleId, message = "" }) {
  if (ruleId !== COMPLEXITY_RULE) return 1;
  const found = message.match(/Complexity from (\d+) to the (\d+) allowed/);
  if (!found) throw new Error(`eslint-ratchet: cannot read the score in "${message}"; the plugin changed its wording.`);
  return Number(found[1]) - Number(found[2]);
}

/** A rise that only warns today (its rule is still before its blocking date). */
export function onlyWarns(rule, today) {
  return rule === COMPLEXITY_RULE && today < COMPLEXITY_BLOCK_FROM;
}

export function isGated(ruleId) {
  if (!ruleId) return false;
  return GATED.some((g) => (g.endsWith("/") ? ruleId.startsWith(g) : ruleId === g));
}

/**
 * @param {Array<{filePath: string, messages: Array<{ruleId: string|null}>}>} results `eslint -f json`
 * @param {string} frontendDir absolute path the file paths are made relative to
 * @returns {Map<string, number>} "frontend/<path>\t<rule>" -> count, gated rules only
 */
export function aggregate(results, frontendDir = FRONTEND_DIR) {
  const out = new Map();
  for (const file of results) {
    const rel = "frontend/" + relative(frontendDir, file.filePath).split(sep).join("/");
    for (const message of file.messages || []) {
      if (!isGated(message.ruleId)) continue;
      // Hooks are newly scanned only for structural coverage; do not expand unrelated ratchets.
      const complexity = message.ruleId === COMPLEXITY_RULE;
      if (rel.startsWith("frontend/hooks/") && !complexity && !message.ruleId.startsWith("structural/")) continue;
      if (rel.startsWith("frontend/__tests__/") && complexity) continue;
      const key = `${rel}\t${message.ruleId}`;
      out.set(key, (out.get(key) || 0) + weight(message));
    }
  }
  return out;
}

export function totalsByRule(rows) {
  const totals = new Map();
  for (const [key, count] of rows) {
    const rule = key.split("\t")[1];
    totals.set(rule, (totals.get(rule) || 0) + count);
  }
  return totals;
}

/**
 * @returns {{ risen: Array<{rule: string, was: number, now: number, where: string[]}>,
 *             fallen: Array<{rule: string, was: number, now: number}>, moved: number }}
 */
export function compare(baseline, current) {
  const was = totalsByRule(baseline);
  const now = totalsByRule(current);
  const risen = [];
  const fallen = [];
  for (const rule of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(rule) || 0;
    const b = now.get(rule) || 0;
    if (b > a) {
      const where = [];
      for (const [key, count] of current) {
        if (key.split("\t")[1] !== rule) continue;
        const before = baseline.get(key) || 0;
        if (count > before) where.push(`${key.split("\t")[0]} (${before} -> ${count})`);
      }
      risen.push({ rule, was: a, now: b, where });
    } else if (b < a) {
      fallen.push({ rule, was: a, now: b });
    }
  }
  let moved = 0;
  for (const [key, count] of current) if ((baseline.get(key) || 0) !== count) moved += 1;
  for (const key of baseline.keys()) if (!current.has(key)) moved += 1;
  return { risen, fallen, moved };
}

export function parseBaseline(text) {
  const rows = new Map();
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [file, rule, count] = line.split("\t");
    rows.set(`${file}\t${rule}`, Number(count));
  }
  return rows;
}

function serialize(rows) {
  const header = [
    "# eslint-ratchet baseline (MEH-3160) — file<TAB>rule<TAB>count, gated rules only.",
    "# sonarjs/cognitive-complexity rows hold points over the limit of 15, not a count of findings.",
    "# The gate is the per-rule TOTAL; these rows name where a rise happened.",
    "# Regenerate: node scripts/checks/eslint-ratchet.mjs --update-baseline (refuses a higher total).",
  ];
  const body = [...rows].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, count]) => `${key}\t${count}`);
  return [...header, ...body].join("\n") + "\n";
}

// MEH-4764: CI passes ESLINT_CACHE_LOCATION on PR runs only (actions/cache keeps
// it between runs). Content strategy: a file is re-linted when its bytes change,
// and ESLint drops the whole cache when the config or plugin versions change.
// Merge-queue batches and staging pushes leave it unset and lint everything.
function cacheArgs() {
  const loc = process.env.ESLINT_CACHE_LOCATION;
  return loc ? ["--cache", "--cache-strategy", "content", "--cache-location", loc] : [];
}

function runEslint(targets) {
  try {
    const stdout = execFileSync("npx", ["eslint", ...cacheArgs(), ...targets, "-f", "json"], {
      cwd: FRONTEND_DIR,
      maxBuffer: MAX_BUFFER,
      stdio: ["ignore", "pipe", "inherit"],
    });
    return JSON.parse(stdout.toString("utf8"));
  } catch (error) {
    // eslint exits 1 when it finds errors; its JSON is still on stdout.
    if (error.stdout && error.stdout.length) return JSON.parse(error.stdout.toString("utf8"));
    throw error;
  }
}

function fail(message) {
  console.error(`eslint-ratchet FAILED — ${message}`);
  process.exit(1);
}

const CONTROL_ANCHORS = 5;

/**
 * Lint a few real files the baseline says have a gated finding; ESLint must
 * report at least one of them. Several anchors, not one: a PR that CLEANS the
 * first baseline file must not go red here for an improvement (review, MEH-3160).
 * A dead ESLint reports none of them, so the control still discriminates.
 */
function control(baseline) {
  const others = controlAnchors(baseline, (rule) => rule !== COMPLEXITY_RULE);
  const complex = controlAnchors(baseline, (rule) => rule === COMPLEXITY_RULE);
  const files = [...new Set([...others, ...complex].map((a) => relative(FRONTEND_DIR, join(REPO_ROOT, a.file))))];
  const seen = files.length ? aggregate(runEslint(files)) : new Map();
  requireControlHit(others, seen);
  if (complex.length) requireControlHit(complex, seen);
}

/** The first few baseline rows of the wanted rules whose file still exists, one per file. */
export function controlAnchors(baseline, wanted, exists = (file) => existsSync(join(REPO_ROOT, file))) {
  const anchors = [];
  for (const [key] of baseline) {
    const [file, rule] = key.split("\t");
    if (!wanted(rule) || anchors.some((a) => a.file === file) || !exists(file)) continue;
    anchors.push({ file, rule });
    if (anchors.length === CONTROL_ANCHORS) break;
  }
  return anchors;
}

function requireControlHit(anchors, seen) {
  if (!anchors.length) fail("control: no baseline row points at a file that exists; every zero in this run is void.");
  const hit = anchors.find((a) => seen.get(`${a.file}\t${a.rule}`));
  if (!hit) {
    fail(`control: ESLint reported none of the ${anchors.length} baseline findings it was pointed at ` +
      `(first: '${anchors[0].rule}' in ${anchors[0].file}). ESLint is not really running, or all of those files ` +
      "were cleaned at once (then run --update-baseline); every zero in this run is void.");
  }
  console.log(`eslint-ratchet control OK — ESLint still reports '${hit.rule}' in ${hit.file}.`);
}

function git(...args) {
  return execFileSync("git", args, { cwd: REPO_ROOT, maxBuffer: MAX_BUFFER, stdio: ["ignore", "pipe", "ignore"] }).toString("utf8");
}

function hasCommit(sha) {
  try { git("cat-file", "-e", sha); return true; } catch { return false; }
}

/**
 * The commit this change is measured against, or null. In CI the checkout is one
 * commit deep: a PR is checked out as its merge into staging and staging is one
 * squash per PR, so either way it is the first parent, fetched by its id. A run
 * started by hand on a branch sees only that branch's last commit; it gates nothing.
 */
function commitBefore() {
  try {
    if (!process.env.GITHUB_ACTIONS) return git("merge-base", "HEAD", "origin/staging").trim();
    const parent = git("cat-file", "-p", "HEAD").match(/^parent ([0-9a-f]{40})$/m)?.[1];
    if (!parent) return null;
    if (!hasCommit(parent)) git("fetch", "--quiet", "--no-tags", "--depth=1", "origin", parent);
    return parent;
  } catch {
    return null;
  }
}

/** The rows of `rows` for these files only: complexity alone, or every other rule. */
function rowsIn(rows, files, complexity) {
  return new Map([...rows].filter(([key]) => {
    const [file, rule] = key.split("\t");
    return (rule === COMPLEXITY_RULE) === complexity && files.has(file);
  }));
}

/** The complexity rise this change itself brings, or null when it brings none. */
export function ownRise(before, current, files) {
  const { risen } = compare(rowsIn(before, files, true), rowsIn(current, files, true));
  return risen[0] || null;
}

/**
 * The findings this change itself adds, per rule, whatever the baseline still
 * allows. A baseline above the real count leaves room: each PR that uses it is
 * green alone, and the queue's batch or the train that joins them is red.
 */
export function addedByChange(before, current, files) {
  return compare(rowsIn(before, files, false), rowsIn(current, files, false)).risen;
}

/** Rows of the files this change touches, as they were at `base`. */
async function rowsAt(base, files) {
  process.chdir(FRONTEND_DIR); // next/babel is looked up from the working directory
  const { ESLint } = createRequire(join(FRONTEND_DIR, "package.json"))("eslint");
  const eslint = new ESLint({ cwd: FRONTEND_DIR, ruleFilter: ({ ruleId }) => isGated(ruleId) });
  const results = [];
  for (const file of files) {
    let code;
    try { code = git("show", `${base}:${file}`); } catch { continue; } // a new file
    results.push(...await eslint.lintText(code, { filePath: join(REPO_ROOT, file) }));
  }
  // An unread file scores 0, and every old point in it would look new.
  const unread = structuralParseFailures(results);
  if (unread.length) fail(`could not parse the earlier version of:\n${unread.join("\n")}`);
  return aggregate(results);
}

/** Every extension ESLint lints here; one left out would let its rise pass unseen. */
export function isSource(file) {
  return /\.[cm]?[jt]sx?$/.test(file);
}

/** A release (staging into main) or its back-merge: many PRs, each judged when it entered staging. */
export function holdsManyPRs({ GITHUB_BASE_REF: base, GITHUB_HEAD_REF: head } = process.env) {
  return (base === "main" && head === "staging") || (base === "staging" && head === "main");
}

/** The files of the scanned folders that this change touches. */
function changedSince(base, dirs) {
  const paths = dirs.map((d) => `frontend/${d}`);
  const changed = git("-c", "core.quotepath=off", "diff", "--name-only", "--no-renames", base, "--", ...paths);
  const added = git("-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard", "--", ...paths);
  return new Set(`${changed}\n${added}`.split("\n").filter(isSource));
}

/** Rises that the baseline hides: this change adds a finding where others had removed one. */
async function risesUnderTheBaseline(current) {
  const base = holdsManyPRs() ? null : commitBefore();
  if (!base) return [];
  const files = changedSince(base, SCAN_DIRS);
  return files.size ? addedByChange(await rowsAt(base, files), current, files) : [];
}

/** Replaces a complexity rise over the baseline by the rise this change brings. */
async function judgeComplexityByChange(risen, current) {
  const over = risen.find((r) => r.rule === COMPLEXITY_RULE);
  if (!over) return risen;
  const rest = risen.filter((r) => r !== over);
  if (holdsManyPRs()) {
    console.log(`  note: ${COMPLEXITY_RULE} is ${over.was} -> ${over.now} over the baseline; a release is not judged, its PRs were.`);
    return rest;
  }
  const base = commitBefore();
  if (!base) {
    console.log("  note: no earlier commit to compare with; complexity is compared to the committed baseline.");
    return risen;
  }
  const files = changedSince(base, SCAN_DIRS.filter((d) => d !== "__tests__"));
  const own = ownRise(await rowsAt(base, files), current, files);
  if (own) return [...rest, own];
  console.log(`  note: ${COMPLEXITY_RULE} is ${over.was} -> ${over.now} over the baseline, but not from this change (${files.size} changed file(s) compared).`);
  return rest;
}

function selfTest() {
  const rows = (pairs) => new Map(pairs);
  const cases = [
    ["same counts pass", rows([["a.js\teqeqeq", 2]]), rows([["a.js\teqeqeq", 2]]), 0],
    ["a new finding in a new file is a rise", rows([["a.js\teqeqeq", 2]]), rows([["a.js\teqeqeq", 2], ["b.js\teqeqeq", 1]]), 1],
    ["a higher count in the same file is a rise", rows([["a.js\teqeqeq", 2]]), rows([["a.js\teqeqeq", 3]]), 1],
    ["moving findings between files is not a rise", rows([["a.js\teqeqeq", 2]]), rows([["b.js\teqeqeq", 2]]), 0],
    ["a rule never seen before is a rise", rows([]), rows([["a.js\treact-hooks/rules-of-hooks", 1]]), 1],
    ["a fix elsewhere does not pay for a different rule", rows([["a.js\teqeqeq", 2]]), rows([["a.js\teqeqeq", 1], ["a.js\tsonarjs/no-dead-store", 1]]), 1],
  ];
  let bad = 0;
  for (const [name, baseline, current, expected] of cases) {
    const got = compare(baseline, current).risen.length;
    if (got !== expected) { bad += 1; console.error(`  self-test FAIL: ${name} — expected ${expected} risen rule(s), got ${got}`); }
  }
  const sample = [{ filePath: join(FRONTEND_DIR, "lib", "x.js"), messages: [{ ruleId: "eqeqeq" }, { ruleId: "id-length" }, { ruleId: null }, { ruleId: "react-hooks/refs" }] }];
  const agg = aggregate(sample);
  if (agg.size !== 2 || agg.get("frontend/lib/x.js\teqeqeq") !== 1 || agg.get("frontend/lib/x.js\treact-hooks/refs") !== 1) {
    bad += 1; console.error("  self-test FAIL: aggregate must keep gated rules only (eqeqeq, react-hooks/refs) and drop id-length / null");
  }
  const score = (n) => ({ ruleId: COMPLEXITY_RULE, message: `Refactor this function to reduce its Cognitive Complexity from ${n} to the 15 allowed.` });
  const lint = (dir, ...scores) => aggregate([{ filePath: join(FRONTEND_DIR, dir, "x.jsx"), messages: scores.map(score) }]);
  const points = (dir, ...scores) => totalsByRule(lint(dir, ...scores)).get(COMPLEXITY_RULE) || 0;
  const pointCases = [
    ["one function at 60 is 45 points", points("lib", 60), 45],
    ["a worse function is a rise though the finding count is the same", compare(lint("lib", 16), lint("lib", 60)).risen.length, 1],
    ["splitting 60 into 25 and 25 is not a rise", compare(lint("lib", 60), lint("lib", 25, 25)).risen.length, 0],
    ["hooks/ is counted", points("hooks", 20), 5],
    ["__tests__/ is not", points("__tests__", 60), 0],
    ["warns the day before", onlyWarns(COMPLEXITY_RULE, "2026-12-29"), true],
    ["blocks on the day", onlyWarns(COMPLEXITY_RULE, COMPLEXITY_BLOCK_FROM), false],
    ["staging's own earlier rise is not this change's", ownRise(lint("lib", 60), lint("lib", 60), new Set(["frontend/lib/x.jsx"])), null],
    ["a point this change adds is", ownRise(lint("lib", 60), lint("lib", 61), new Set(["frontend/lib/x.jsx"]))?.now, 46],
    ["a tangled function in a new file is", ownRise(new Map(), lint("lib", 20), new Set(["frontend/lib/x.jsx"]))?.now, 5],
    ["a finding added under a roomy baseline is seen", addedByChange(rows([["a.js\teqeqeq", 0], ["b.js\teqeqeq", 1]]), rows([["a.js\teqeqeq", 1], ["b.js\teqeqeq", 0]]), new Set(["a.js"]))[0]?.now, 1],
    ["a finding moved between two changed files is not", addedByChange(rows([["a.js\teqeqeq", 1]]), rows([["b.js\teqeqeq", 1]]), new Set(["a.js", "b.js"])).length, 0],
    ["a file the change did not touch is not its fault", addedByChange(rows([]), rows([["c.js\teqeqeq", 1]]), new Set(["a.js"])).length, 0],
    ["complexity is judged on its own", addedByChange(rows([]), rows([[`a.js\t${COMPLEXITY_RULE}`, 9]]), new Set(["a.js"])).length, 0],
    ["complexity has control rows of its own", controlAnchors(new Map([["a.js\teqeqeq", 1], [`b.js\t${COMPLEXITY_RULE}`, 9]]), (rule) => rule === COMPLEXITY_RULE, () => true)[0]?.file, "b.js"],
    ["a .cjs file is compared", isSource("frontend/lib/x.cjs") && isSource("frontend/lib/x.mts") && isSource("frontend/app/x.jsx"), true],
    ["a stylesheet is not", isSource("frontend/app/x.css"), false],
    ["a release is not judged as one change", holdsManyPRs({ GITHUB_BASE_REF: "main", GITHUB_HEAD_REF: "staging" }), true],
    ["a hotfix into main is", holdsManyPRs({ GITHUB_BASE_REF: "main", GITHUB_HEAD_REF: "feature/meh-1-x" }), false],
    ["a PR into staging is", holdsManyPRs({ GITHUB_BASE_REF: "staging", GITHUB_HEAD_REF: "feature/meh-1-x" }), false],
    ["no other rule gets the grace", onlyWarns("eqeqeq", "2026-01-01"), false],
  ];
  for (const [name, got, expected] of pointCases) {
    if (got !== expected) { bad += 1; console.error(`  self-test FAIL: ${name} — expected ${expected}, got ${got}`); }
  }
  let unreadable = false;
  try { weight({ ruleId: COMPLEXITY_RULE, message: "too complex" }); } catch { unreadable = true; }
  if (!unreadable) { bad += 1; console.error("  self-test FAIL: a score it cannot read must throw, not count as zero"); }
  const fatalFixtures = [
    { filePath: join(FRONTEND_DIR, "hooks", "invalid.tsx"), messages: [{ fatal: true, line: 1, message: "bad TSX" }] },
    { filePath: join(FRONTEND_DIR, "lib", "invalid.mjs"), messages: [{ fatal: true, line: 2, message: "bad module" }] },
    { filePath: join(FRONTEND_DIR, "app", "invalid.js"), messages: [{ fatal: true, line: 3, message: "bad JS" }] },
    { filePath: join(FRONTEND_DIR, "__tests__", "unrelated.ts"), messages: [{ fatal: true, message: "unrelated" }] },
  ];
  if (JSON.stringify(structuralParseFailures(fatalFixtures)) !== JSON.stringify(["hooks/invalid.tsx:1: bad TSX", "lib/invalid.mjs:2: bad module", "app/invalid.js:3: bad JS"])) {
    bad += 1; console.error("  self-test FAIL: source parse failures must fail closed only within structural scope");
  }
  if (bad) fail(`${bad} self-test case(s) failed; the comparator cannot be trusted.`);
  console.log(`eslint-ratchet self-test PASS — ${cases.length + pointCases.length + 3} case(s).`);
  // The anchored case: the real ESLint, the real config, one real repo file.
  control(parseBaseline(readFileSync(BASELINE_PATH, "utf8")));
}

export function structuralParseFailures(results, frontendDir = FRONTEND_DIR) {
  return results.flatMap(({ filePath, messages = [] }) => {
    const rel = relative(frontendDir, filePath).split(sep).join("/");
    if (!/^(app|components|lib|hooks)\//.test(rel) || !isSource(rel)) return [];
    return messages.filter(({ fatal }) => fatal)
      .map(({ line, message }) => `${rel}:${line ?? "?"}: ${message}`);
  });
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  if (flag("--self-test")) return selfTest();

  const jsonAt = args.indexOf("--eslint-json");
  const captured = jsonAt !== -1 ? args[jsonAt + 1] : null;
  const baselineExists = existsSync(BASELINE_PATH);
  const baseline = baselineExists ? parseBaseline(readFileSync(BASELINE_PATH, "utf8")) : new Map();

  if (!captured && baselineExists && !flag("--update-baseline")) control(baseline);

  const results = captured ? JSON.parse(readFileSync(captured, "utf8")) : runEslint(SCAN_DIRS);
  const scanned = results.filter((r) => SCAN_DIRS.some((d) => relative(FRONTEND_DIR, r.filePath).split(sep)[0] === d));
  if (scanned.length === 0) fail("ESLint returned 0 files under app/, components/, lib/, hooks/, __tests__/ — nothing was linted, so nothing was checked.");
  const fatal = structuralParseFailures(scanned);
  if (fatal.length) fail(`could not parse structural source files:\n${fatal.join("\n")}`);
  const current = aggregate(scanned);
  const compared = compare(baseline, current);
  const { fallen, moved } = compared;
  const risen = captured || flag("--update-baseline") ? compared.risen : await judgeComplexityByChange(compared.risen, current);
  const total = (rows) => [...rows.values()].reduce((a, b) => a + b, 0);

  if (flag("--update-baseline")) {
    if (risen.length && baselineExists && !flag("--allow-increase")) {
      for (const r of risen) console.error(`  ${r.rule}: ${r.was} -> ${r.now}`);
      fail("refusing to write a baseline with a higher total. Fix the new findings, or pass --allow-increase and say why in the PR.");
    }
    writeFileSync(BASELINE_PATH, serialize(current));
    console.log(`eslint-ratchet baseline written — ${total(current)} finding(s) in ${current.size} (file, rule) row(s), ${scanned.length} files scanned.`);
    return;
  }

  if (!baselineExists) fail(`no baseline at ${relative(REPO_ROOT, BASELINE_PATH)}; run --update-baseline once.`);
  console.log(`eslint-ratchet: ${scanned.length} files scanned; gated findings ${total(current)} (baseline ${total(baseline)}).`);
  for (const f of fallen) console.log(`  improved: ${f.rule} ${f.was} -> ${f.now} (run --update-baseline to lock it in)`);
  const today = process.env.ESLINT_RATCHET_TODAY || new Date().toISOString().slice(0, 10);
  for (const r of risen) {
    const warns = onlyWarns(r.rule, today);
    console.error(`  ${warns ? "WARNING (blocks from " + COMPLEXITY_BLOCK_FROM + ")" : "NEW"}: ${r.rule} ${r.was} -> ${r.now}`);
    for (const w of r.where) console.error(`       ${w}`);
    if (r.rule === COMPLEXITY_RULE) {
      console.error("       These are points over the limit of 15. Move the branch you added into a small function, hook or component of its own.");
      if (warns) console.log(`::warning::eslint-ratchet: function complexity rose ${r.was} -> ${r.now} (blocks from ${COMPLEXITY_BLOCK_FROM}): ${r.where.join("; ")}`);
    }
  }
  const blocking = risen.filter((r) => !onlyWarns(r.rule, today));
  if (blocking.length) {
    fail(`${blocking.length} gated rule(s) have more findings than the baseline. These were warnings until MEH-3160; fix them (npx eslint <file>).`);
  }
  const hidden = captured ? [] : await risesUnderTheBaseline(current);
  for (const r of hidden) {
    console.error(`  ADDED: ${r.rule}, ${r.now - r.was} more in the files this change touches`);
    for (const w of r.where) console.error(`       ${w}`);
  }
  if (hidden.length) {
    fail(`${hidden.length} gated rule(s) gained a finding that only fits because others removed some. Two such PRs are green alone and red together; fix them (npx eslint <file>).`);
  }
  if (!risen.length && moved) console.log(`  note: ${moved} baseline row(s) are stale (code moved or was fixed); totals did not rise.`);
  console.log(`eslint-ratchet OK — ${risen.length ? "a rise that only warns until its date" : "no gated rule above its baseline"}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
