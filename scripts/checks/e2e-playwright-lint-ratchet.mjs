#!/usr/bin/env node
/**
 * e2e-playwright-lint-ratchet — findings of eslint-plugin-playwright's
 * recommended rules in frontend/e2e can only go down (MEH-4707).
 *
 * WHY THIS EXISTS
 * ---------------
 * Sapir 17/12: check the E2E suite against Playwright's best practices.
 * Playwright's guide (playwright.dev/docs/best-practices, «Lint your tests»)
 * names eslint-plugin-playwright, and its `flat/recommended` set is the
 * machine-checkable half of that guide: web-first assertions instead of
 * reading a value and comparing it, no `waitForTimeout`, no
 * `waitForSelector`, no `force: true`, an expect in every test, valid expects.
 * Measured 17/12 over 217 files: 66 `waitForTimeout`, 28 tests with no
 * expect, 14 length checks done by hand, 9 `waitForSelector`, and more. The
 * clear ones were fixed in the same PR; the rest are frozen here, so a NEW
 * one fails and the count only goes down.
 *
 * WHAT IT GATES
 * -------------
 * Every file under frontend/e2e (helpers and scripts too: a hard wait in a
 * helper reaches every spec that calls it), the rules GATED_RULES exports from
 * frontend/e2e/playwright-recommended.eslint.config.mjs. Three self-skip rules
 * and networkidle have their own owners (listed there).
 *
 * The gate is the per-rule TOTAL; the (file, rule) rows name where it rose
 * (compare() from eslint-ratchet.mjs). A deliberate case says why where it
 * lives: `// eslint-disable-next-line playwright/<rule> -- <reason>`; a disable
 * of a gated rule with no ` -- reason` is itself counted.
 *
 * A NULL RESULT IS NOT A PASS
 * ---------------------------
 * Each run first lints a snippet that breaks a gated rule on purpose and
 * requires ESLint to report it (the control): a dead ESLint prints the same
 * zero as a clean tree. Since MEH-4707 fixed the last finding the baseline is
 * empty, so any finding at all fails.
 *
 * USAGE
 *   node scripts/checks/e2e-playwright-lint-ratchet.mjs                    # compare
 *   node scripts/checks/e2e-playwright-lint-ratchet.mjs --update-baseline  # refuses a higher total
 *   node scripts/checks/e2e-playwright-lint-ratchet.mjs --self-test
 * Runs inside `npm run lint:ratchet` (frontend lint job).
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { compare, parseBaseline } from "./eslint-ratchet.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const FRONTEND_DIR = join(REPO_ROOT, "frontend");
const BASELINE_PATH = join(HERE, "e2e-playwright-lint-baseline.tsv");
const CONFIG = "e2e/playwright-recommended.eslint.config.mjs";
const MAX_BUFFER = 256 * 1024 * 1024;
const NO_REASON = "disable-without-reason";
const NAME = "e2e-playwright-lint-ratchet";

async function gatedRules() {
  const mod = await import(pathToFileURL(join(FRONTEND_DIR, CONFIG)).href);
  return mod.GATED_RULES;
}

/** Disables that can hide a gated rule (name one, or name none) with no ` -- reason`. */
export function disablesWithoutReason(source, rules) {
  let count = 0;
  for (const line of source.split("\n")) {
    const match = /(?:\/\/|\/\*)\s*eslint-disable(?:-next-line|-line)?(?![\w-])(.*)$/.exec(line);
    if (!match) continue;
    const body = match[1].split("*/")[0];
    const [ruleList, ...reasonParts] = body.split(" -- ");
    const named = ruleList.trim();
    if (named && !rules.some((rule) => named.includes(rule))) continue;
    if (!reasonParts.join(" -- ").trim()) count += 1;
  }
  return count;
}

export function aggregate(results, rules, read = (path) => readFileSync(path, "utf8")) {
  const out = new Map();
  for (const file of results) {
    const rel = "frontend/" + relative(FRONTEND_DIR, file.filePath).split(sep).join("/");
    for (const message of file.messages || []) {
      if (!rules.includes(message.ruleId)) continue;
      const key = `${rel}\t${message.ruleId}`;
      out.set(key, (out.get(key) || 0) + 1);
    }
    const bare = disablesWithoutReason(read(file.filePath), rules);
    if (bare) out.set(`${rel}\t${NO_REASON}`, bare);
  }
  return out;
}

function serialize(rows) {
  const header = [
    `# ${NAME} baseline (MEH-4707) — file<TAB>rule<TAB>count.`,
    "# The gate is the per-rule TOTAL; these rows name where a rise happened.",
    `# Regenerate: node scripts/checks/${NAME}.mjs --update-baseline (refuses a higher total).`,
  ];
  const body = [...rows].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, count]) => `${key}\t${count}`);
  return [...header, ...body].join("\n") + "\n";
}

function fail(message) {
  console.error(`${NAME} FAILED — ${message}`);
  process.exit(1);
}

function runEslint(targets) {
  const args = ["eslint", "--no-config-lookup", "-c", CONFIG, ...targets, "-f", "json"];
  let stdout;
  try {
    stdout = execFileSync("npx", args, { cwd: FRONTEND_DIR, maxBuffer: MAX_BUFFER, stdio: ["ignore", "pipe", "inherit"] });
  } catch (error) {
    if (!error.stdout || !error.stdout.length) throw error;
    stdout = error.stdout;
  }
  const results = JSON.parse(stdout.toString("utf8"));
  const broken = results.filter((r) => (r.messages || []).some((m) => m.fatal));
  if (broken.length) {
    fail(`ESLint could not parse ${broken.length} file(s) (first: ${relative(REPO_ROOT, broken[0].filePath)}); an unparsed file is an unchecked file.`);
  }
  return results;
}

/**
 * The control lints a snippet that breaks the rule on purpose, under a path
 * inside e2e/ that exists only on stdin, and requires ESLint to report it.
 * Not a baseline row: the baseline is empty since every finding was fixed
 * (MEH-4707), and an empty baseline cannot point at anything.
 */
export const CONTROL_FILE = "e2e/__lint-ratchet-control__.spec.ts";
export const CONTROL_SOURCE = [
  'import { test } from "@playwright/test";',
  'test("control", async ({ page }) => {',
  "  await page.waitForTimeout(1);",
  "});",
  "",
].join("\n");

function control(rules) {
  const args = ["eslint", "--no-config-lookup", "-c", CONFIG, "--stdin", "--stdin-filename", CONTROL_FILE, "-f", "json"];
  let stdout;
  try {
    stdout = execFileSync("npx", args, { cwd: FRONTEND_DIR, input: CONTROL_SOURCE, maxBuffer: MAX_BUFFER, stdio: ["pipe", "pipe", "inherit"] });
  } catch (error) {
    if (!error.stdout || !error.stdout.length) fail(`control: ESLint did not run on the control snippet (${error.message.split("\n")[0]}); every zero in this run is void.`);
    stdout = error.stdout;
  }
  const [result] = JSON.parse(stdout.toString("utf8"));
  const hit = (result?.messages || []).some((m) => m.ruleId === "playwright/no-wait-for-timeout" && rules.includes(m.ruleId));
  if (!hit) {
    fail(`control: ESLint did not report 'playwright/no-wait-for-timeout' in a snippet that breaks it (${CONTROL_FILE}); every zero in this run is void.`);
  }
  console.log(`${NAME} control OK — ESLint reports 'playwright/no-wait-for-timeout' in the control snippet.`);
}

async function selfTest() {
  const rules = await gatedRules();
  let ran = 0;
  let bad = 0;
  const check = (name, ok) => { ran += 1; if (!ok) { bad += 1; console.error(`  self-test FAIL: ${name}`); } };
  check("the recommended set is read (web-first assertions gated)", rules.includes("playwright/prefer-web-first-assertions"));
  check("waitForTimeout is gated", rules.includes("playwright/no-wait-for-timeout"));
  check("a self-skip rule is left to its own ratchet", !rules.includes("playwright/no-skipped-test"));
  check("a disable with a reason is not counted", disablesWithoutReason("// eslint-disable-next-line playwright/no-wait-for-timeout -- the subject is a timer", rules) === 0);
  check("a disable with no reason is counted", disablesWithoutReason("// eslint-disable-next-line playwright/no-force-option", rules) === 1);
  check("a bare disable is counted", disablesWithoutReason("/* eslint-disable */", rules) === 1);
  check("a disable of another rule is not ours", disablesWithoutReason("// eslint-disable-next-line no-console", rules) === 0);
  const agg = aggregate([{ filePath: join(FRONTEND_DIR, "e2e", "x.spec.ts"), messages: [{ ruleId: "playwright/no-wait-for-timeout" }, { ruleId: "no-console" }] }], rules, () => "");
  check("aggregate keeps gated rules and drops the rest", agg.size === 1 && agg.get("frontend/e2e/x.spec.ts\tplaywright/no-wait-for-timeout") === 1);
  const risen = compare(new Map([["a.ts\tplaywright/no-wait-for-timeout", 1]]), new Map([["a.ts\tplaywright/no-wait-for-timeout", 1], ["b.ts\tplaywright/no-wait-for-timeout", 1]])).risen.length;
  check("a new hard wait in a new file is a rise", risen === 1);
  if (bad) fail(`${bad} of ${ran} self-test case(s) failed.`);
  console.log(`${NAME} self-test PASS — ${ran} case(s).`);
  control(rules);
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (name) => args.includes(name);
  if (flag("--self-test")) return selfTest();
  const rules = await gatedRules();

  const baselineExists = existsSync(BASELINE_PATH);
  const baseline = baselineExists ? parseBaseline(readFileSync(BASELINE_PATH, "utf8")) : new Map();
  if (!flag("--update-baseline")) control(rules);

  const results = runEslint(["e2e"]);
  if (results.length === 0) fail("ESLint returned 0 files under e2e/ — nothing was linted, so nothing was checked.");
  const current = aggregate(results, rules);
  const { risen, fallen, moved } = compare(baseline, current);
  const total = (rows) => [...rows.values()].reduce((a, b) => a + b, 0);

  if (flag("--update-baseline")) {
    if (risen.length && baselineExists && !flag("--allow-increase")) {
      for (const r of risen) console.error(`  ${r.rule}: ${r.was} -> ${r.now}`);
      fail("refusing to write a baseline with a higher total. Fix the new findings, or pass --allow-increase and say why in the PR.");
    }
    writeFileSync(BASELINE_PATH, serialize(current));
    console.log(`${NAME} baseline written — ${total(current)} finding(s) in ${current.size} (file, rule) row(s), ${results.length} files scanned.`);
    return;
  }

  if (!baselineExists) fail(`no baseline at ${relative(REPO_ROOT, BASELINE_PATH)}; run --update-baseline once.`);
  console.log(`${NAME}: ${results.length} files scanned; findings ${total(current)} (baseline ${total(baseline)}).`);
  for (const f of fallen) console.log(`  improved: ${f.rule} ${f.was} -> ${f.now} (run --update-baseline to lock it in)`);
  if (risen.length) {
    for (const r of risen) {
      console.error(`  NEW: ${r.rule} ${r.was} -> ${r.now}`);
      for (const w of r.where) console.error(`       ${w}`);
    }
    fail(`${risen.length} rule(s) have more findings than the baseline. Playwright's best practices: wait for the ` +
      "outcome with a web-first assertion (await expect(locator).toBeVisible()/toHaveText()/toHaveCount()), not a fixed " +
      "wait or a value read once. A deliberate case: `// eslint-disable-next-line <rule> -- <reason>`.");
  }
  if (moved) console.log(`  note: ${moved} baseline row(s) are stale (code moved or was fixed); totals did not rise.`);
  console.log(`${NAME} OK — no rule above its baseline.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
