#!/usr/bin/env node
/**
 * Purpose:  Fail on any finding of eslint-plugin-playwright's recommended
 *           rules in frontend/e2e (MEH-4707).
 * Does NOT: judge what a spec checks, only how it is written.
 *
 * e2e-playwright-lint-ratchet — eslint-plugin-playwright's recommended rules
 * hold in frontend/e2e with zero findings (MEH-4707).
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
 * clear ones were fixed in #6763 and the last 68 after it, so the gate is now
 * absolute: any finding fails. There is no baseline to raise (an empty
 * baseline file could be refilled by hand or by --allow-increase; the
 * reviewer of the zero-finding PR asked for none to exist).
 *
 * WHAT IT GATES
 * -------------
 * Every file under frontend/e2e (helpers and scripts too: a hard wait in a
 * helper reaches every spec that calls it), the rules GATED_RULES exports from
 * frontend/e2e/playwright-recommended.eslint.config.mjs. Three self-skip rules
 * and networkidle have their own owners (listed there).
 *
 * Plus one house rule, e2e-sticky/visible-before-click (frontend/eslint-rules/e2e-sticky.mjs,
 * MEH-3880): a click on a sticky/fixed control (a short testid list there) needs
 * `await expect(x).toBeInViewport()` (or `await expectSeen(x)`) before it in the same block, after the last
 * scroll. PR #6576: Playwright's click retry scrolled the sticky header button
 * into view, the page jumped to the top, the click timed out. Its blind spots
 * are listed in that file's header.
 *
 * Any finding fails, and the output names its file and rule. A deliberate case says why where it
 * lives: `// eslint-disable-next-line playwright/<rule> -- <reason>`; a disable
 * of a gated rule with no ` -- reason` is itself counted.
 *
 * A NULL RESULT IS NOT A PASS
 * ---------------------------
 * Each run first lints five snippets that break a gated rule on purpose
 * (a wait, a force option, a test with no expect, a sticky click with no
 * visibility wait, a bare mouse.wheel) and requires ESLint to
 * report each (the control), and fails if it linted fewer than MIN_FILES
 * files: a dead ESLint prints the same zero as a clean tree.
 *
 * USAGE
 *   node scripts/checks/e2e-playwright-lint-ratchet.mjs               # gate
 *   node scripts/checks/e2e-playwright-lint-ratchet.mjs --self-test
 * Runs inside `npm run lint:ratchet` (frontend lint job).
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "..", "..");
const FRONTEND_DIR = join(REPO_ROOT, "frontend");
/** Fewer files than this under e2e/ means the lint did not see the suite. */
const MIN_FILES = 150;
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

export const CONTROL_FILE = "e2e/__lint-ratchet-control__.spec.ts";
/** The house rule of eslint-rules/e2e-sticky.mjs (MEH-3880). */
export const STICKY_RULE = "e2e-sticky/visible-before-click";
/** MEH-4781: `mouse.wheel` throws in mobile WebKit. */
export const WHEEL_RULE = "e2e-sticky/no-bare-wheel";
/** PR #6576's shape: scroll, then click the sticky header's location button; `before` goes between the two. */
export function stickySnippet(before) {
  return 'import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n' +
    '  await page.mouse.wheel(0, 900);\n  const place = page.getByTestId("header-home-location");\n' +
    before + "  await place.click();\n  await expect(page).toHaveTitle(/x/);\n});\n";
}
/** One snippet per kind of rule a control must still see: a wait, an option, a missing expect. */
export const CONTROLS = [
  { rule: "playwright/no-wait-for-timeout", source: 'import { test } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.waitForTimeout(1);\n  await page.title();\n});\n' },
  { rule: "playwright/no-force-option", source: 'import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.locator("a").click({ force: true });\n  await expect(page).toHaveTitle(/x/);\n});\n' },
  { rule: "playwright/expect-expect", source: 'import { test } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.goto("/");\n});\n' },
  { rule: STICKY_RULE, source: stickySnippet("") },
  { rule: WHEEL_RULE, source: stickySnippet("") },
];

function lintStdin(source) {
  const args = ["eslint", "--no-config-lookup", "-c", CONFIG, "--stdin", "--stdin-filename", CONTROL_FILE, "-f", "json"];
  try {
    return execFileSync("npx", args, { cwd: FRONTEND_DIR, input: source, maxBuffer: MAX_BUFFER, stdio: ["pipe", "pipe", "inherit"] });
  } catch (error) {
    if (!error.stdout || !error.stdout.length) fail(`control: ESLint did not run on a control snippet (${error.message.split("\n")[0]}); every zero in this run is void.`);
    return error.stdout;
  }
}

/**
 * The control lints snippets that break a rule on purpose, under a path
 * inside e2e/ that exists only on stdin (same config, same cwd as the real
 * run), and requires ESLint to report each one. A dead ESLint, a config that
 * stopped matching e2e/, or a gated rule that went quiet prints the same zero
 * as a clean tree.
 */
/** The rule ids ESLint reports for one snippet. */
function reportedRules(source) {
  const [result] = JSON.parse(lintStdin(source).toString("utf8"));
  return (result?.messages || []).map((m) => m.ruleId);
}

function control(rules) {
  for (const { rule, source } of CONTROLS) {
    const [result] = JSON.parse(lintStdin(source).toString("utf8"));
    const hit = rules.includes(rule) && (result?.messages || []).some((m) => m.ruleId === rule);
    if (!hit) fail(`control: ESLint did not report '${rule}' in a snippet that breaks it (${CONTROL_FILE}); every zero in this run is void.`);
  }
  console.log(`${NAME} control OK — ESLint reports ${CONTROLS.map((c) => c.rule).join(", ")} in their control snippets.`);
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
  check("every control names a gated rule", CONTROLS.every((c) => rules.includes(c.rule)));
  // MEH-3880: the sticky-click rule, on PR #6576's shape (scroll, then click the sticky header button).
  const sticky = (before) => reportedRules(stickySnippet(before)).filter((r) => r === STICKY_RULE).length;
  check("sticky: a click with no visibility wait is red", sticky("") === 1);
  check("sticky: a hard `await expect(place).toBeInViewport()` before the click is green", sticky("  await expect(place).toBeInViewport();\n") === 0);
  check("sticky: a `.not.toBeInViewport()` is not a wait", sticky("  await expect(place).not.toBeInViewport();\n") === 1);
  check("sticky: a wait on another locator is not this one's", sticky('  await expect(page.getByTestId("x")).toBeInViewport();\n') === 1);
  check("sticky: a wait followed by a scrollPage() is void", sticky("  await expect(place).toBeInViewport();\n  await scrollPage(page, 300);\n") === 1);
  check("sticky: a wait followed by a scroll is void", sticky("  await expect(place).toBeInViewport();\n  await page.mouse.wheel(0, 300);\n") === 1);
  // PR #6794 review: four shapes the first version passed wrongly. The wait counts only when it is an
  // awaited statement of its own in the click's block, on the click's own locator, with no scroll after it.
  // PR #6794 review round 2: toBeVisible() is attached + visible, not "inside the viewport"
  // (playwright.dev/docs/api/class-locatorassertions), and expect.soft() fails and carries on into the click
  // (playwright.dev/docs/test-assertions#soft-assertions). Neither guarantees the click needs no scroll.
  check("sticky: `toBeVisible()` alone (a visible sticky control can be off-screen) is not a wait", sticky("  await expect(place).toBeVisible();\n") === 1);
  check("sticky: `expect.soft(place).toBeVisible()` is not a wait", sticky("  await expect.soft(place).toBeVisible();\n") === 1);
  check("sticky: `expect.soft(place).toBeInViewport()` is not a wait (a failed soft assertion continues into the click)", sticky("  await expect.soft(place).toBeInViewport();\n") === 1);
  check("sticky: a hard `toBeInViewport()` followed by a `toBeVisible()` is still green", sticky("  await expect(place).toBeInViewport();\n  await expect(place).toBeVisible();\n") === 0);
  check("sticky: an unawaited `expect(place).toBeInViewport()` is not a wait", sticky("  expect(place).toBeInViewport();\n") === 1);
  check("sticky: a wait inside a callback that may never run is not a wait",
    sticky("  const later = async () => { await expect(place).toBeInViewport(); };\n") === 1);
  check("sticky: a wait in a deferred `.then` callback is not a wait",
    sticky("  page.title().then(async () => { await expect(place).toBeInViewport(); });\n") === 1);
  check("sticky: a wait followed by a scroll in the same statement is void",
    sticky("  await expect(place).toBeInViewport().then(() => page.mouse.wheel(0, 300));\n") === 1);
  check("sticky: a wait in a `Promise.all` that also scrolls is void",
    sticky("  await Promise.all([expect(place).toBeInViewport(), page.mouse.wheel(0, 300)]);\n") === 1);
  check("sticky: a wait followed by keyboard End is void", sticky('  await expect(place).toBeInViewport();\n  await page.keyboard.press("End");\n') === 1);
  check("sticky: a wait followed by Control+End is void", sticky('  await expect(place).toBeInViewport();\n  await page.keyboard.press("Control+End");\n') === 1);
  check("sticky: a wait followed by a page.evaluate scroll is void",
    sticky("  await expect(place).toBeInViewport();\n  await page.evaluate(() => window.scrollTo(0, 900));\n") === 1);
  check("sticky: a visible parent is not proof for a child control",
    reportedRules('import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.mouse.wheel(0, 900);\n' +
      '  const bar = page.getByTestId("order-bar");\n  await expect(bar).toBeInViewport();\n  await bar.getByTestId("order-bar-open").click();\n' +
      "  await expect(page).toHaveTitle(/x/);\n});\n").includes(STICKY_RULE));
  check("sticky: a visible parent is not proof for `.first()` of a child",
    reportedRules('import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.mouse.wheel(0, 900);\n' +
      '  const nav = page.getByTestId("bottom-nav");\n  await expect(nav).toBeInViewport();\n  await nav.locator("a").first().click();\n' +
      "  await expect(page).toHaveTitle(/x/);\n});\n").includes(STICKY_RULE));
  check("sticky: `expect(btn)` still covers `btn.first().click()`",
    sticky("  await expect(place).toBeInViewport();\n") === 0 &&
    !reportedRules('import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n' +
      '  const place = page.getByTestId("header-home-location");\n  await expect(place).toBeInViewport();\n  await place.first().click();\n' +
      "  await expect(page).toHaveTitle(/x/);\n});\n").includes(STICKY_RULE));
  check("sticky: `await expectSeen(place)` counts as the wait", sticky("  await expectSeen(place);\n") === 0);
  check("sticky: an inline chain on a sticky testid is seen",
    reportedRules('import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.getByTestId("order-bar-open").click();\n  await expect(page).toHaveTitle(/x/);\n});\n').includes(STICKY_RULE));
  check("sticky: a click on a testid not on the list is not ours",
    !reportedRules('import { test, expect } from "@playwright/test";\ntest("c", async ({ page }) => {\n  await page.getByTestId("order-add").click();\n  await expect(page).toHaveTitle(/x/);\n});\n').includes(STICKY_RULE));
  check("sticky: a disable with a reason is not counted",
    disablesWithoutReason("// eslint-disable-next-line e2e-sticky/visible-before-click -- the page cannot scroll here", rules) === 0);
  check("sticky: a disable with no reason is counted",
    disablesWithoutReason("// eslint-disable-next-line e2e-sticky/visible-before-click", rules) === 1);
  if (bad) fail(`${bad} of ${ran} self-test case(s) failed.`);
  console.log(`${NAME} self-test PASS — ${ran} case(s).`);
  control(rules);
}

async function main() {
  if (process.argv.includes("--self-test")) return selfTest();
  const rules = await gatedRules();
  control(rules);

  const results = runEslint(["e2e"]);
  if (results.length < MIN_FILES) fail(`ESLint linted ${results.length} file(s) under e2e/, fewer than ${MIN_FILES}; the suite was not seen, so nothing was checked.`);
  const current = aggregate(results, rules);
  if (current.size) {
    for (const [key, count] of [...current].sort()) {
      const [file, rule] = key.split("\t");
      console.error(`  ${rule} ×${count}  ${file}`);
    }
    fail(`${[...current.values()].reduce((a, b) => a + b, 0)} finding(s). Playwright's best practices: wait for the ` +
      "outcome with a web-first assertion (await expect(locator).toBeVisible()/toHaveText()/toHaveCount()), not a fixed " +
      "wait or a value read once. A deliberate case: `// eslint-disable-next-line <rule> -- <reason>`.");
  }
  console.log(`${NAME} OK — ${results.length} files under e2e/, 0 findings.`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
