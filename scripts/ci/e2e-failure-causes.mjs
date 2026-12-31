#!/usr/bin/env node
/**
 * MEH-4467 — the failures of one E2E run, grouped by their shared cause.
 *
 * From 20/12 to 31/12/2026, 143 red runs held 1,067 failed tests, and 31 runs
 * held 74% of them: one wrong date on the server failed up to 52 tests with 25
 * different names (React #418, fixed in #7012). A list of names hides that; the
 * error text shows it. A retry-pass is listed too, because Google measured a
 * real fault of the product behind 1 in 6 tests that a code change made flaky
 * (testing.googleblog.com, 2017-04).
 *
 * Usage: node scripts/ci/e2e-failure-causes.mjs <merged results.json>
 * Prints markdown for the run's summary page. Never decides red or green.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";
import { stripAnsi } from "./flaky-to-linear.mjs";

/** Lines of a load-guard failure that name the problem («- layout shift: …»). */
const GUARD_PROBLEM = /^- .+/;
const MAX_CAUSE = 160;
const MAX_TESTS = 8;

/** What one test's page, id or number adds is not part of the cause; an answer's status and React's error number are. */
function withoutParticulars(text) {
  return text
    .replace(/https?:\/\/[^\s"'<>)]+/g, "<url>")
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "<id>")
    .replace(/(^|[\s"'«(@])\/[\w[\]%-][^\s"'»):,]*/g, "$1<path>")
    .replace(/(?<!#|got |status |HTTP |returned |[\d.])\d+(?:\.\d+)?/g, "N")
    .replace(/\s+/g, " ")
    .trim();
}

/** The sentence two failures share when they have one cause. */
export function causeOf(message) {
  const lines = stripAnsi(message ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return "(no error text in the report)";
  if (/load guard/i.test(lines[0])) {
    const problem = lines.slice(1).find((l) => GUARD_PROBLEM.test(l));
    if (problem) return withoutParticulars(problem.slice(2)).slice(0, MAX_CAUSE);
  }
  const locator = lines.find((l) => /^Locator:/.test(l));
  const received = lines.find((l) => /^Received( string)?:/.test(l));
  return withoutParticulars([lines[0], locator, received].filter(Boolean).join(" · ")).slice(0, MAX_CAUSE);
}

/** @returns {{ cause: string, tests: Set<string>, failed: number, flaky: number }[]} the widest cause first */
export function groupByCause(report) {
  const groups = new Map();
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        if (t.status !== "unexpected" && t.status !== "flaky") continue;
        const first = (t.results ?? []).find((r) => r.status !== "passed" && r.status !== "skipped");
        const cause = causeOf(first?.error?.message ?? first?.errors?.[0]?.message);
        const group = groups.get(cause) ?? { cause, tests: new Set(), failed: 0, flaky: 0 };
        group[t.status === "flaky" ? "flaky" : "failed"] += 1;
        group.tests.add(`${basename(spec.file ?? suite.file ?? "")}:${spec.line} «${spec.title.slice(0, 50)}» [${t.projectName}]`);
        groups.set(cause, group);
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  };
  for (const s of report.suites ?? []) walk(s);
  return [...groups.values()].sort((a, b) => b.failed + b.flaky - (a.failed + a.flaky) || a.cause.localeCompare(b.cause));
}

const cell = (text) => text.replaceAll("|", "\\|").replaceAll("`", "'");

export function toMarkdown(groups) {
  if (!groups.length) return "";
  const failed = groups.reduce((n, g) => n + g.failed, 0);
  const flaky = groups.reduce((n, g) => n + g.flaky, 0);
  const rows = groups.map((g) => {
    const names = [...g.tests];
    const more = names.length > MAX_TESTS ? `, and ${names.length - MAX_TESTS} more` : "";
    return `| ${g.failed} | ${g.flaky} | ${cell(g.cause)} | ${cell(names.slice(0, MAX_TESTS).join(", "))}${more} |`;
  });
  return [
    `### ${failed} failed and ${flaky} passed only on retry, ${groups.length} different error text(s)`,
    "",
    "Start at the top row: many tests with one text usually have one cause.",
    "",
    "| failed | on retry | error | tests |",
    "|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [file] = process.argv.slice(2);
  if (!file) {
    console.error("usage: e2e-failure-causes.mjs <results.json>");
    process.exit(2);
  }
  process.stdout.write(toMarkdown(groupByCause(JSON.parse(readFileSync(file, "utf8")))));
}
