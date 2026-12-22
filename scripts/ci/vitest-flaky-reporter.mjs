/**
 * MEH-4763 — vitest reporter that lists the tests that passed only on a retry.
 *
 * In a merge-queue batch, the PR Checks workflow runs vitest with `--retry=1`
 * (a PR run keeps retry 0, so a flaky test still shows red where its author
 * sees it). A test that needed the retry is a flake: this reporter writes it
 * to the file named by VITEST_FLAKY_OUT, and scripts/ci/flaky-to-linear.mjs
 * --entries turns each one into a Linear card (or a comment on its open card),
 * the same path E2E flakes take (MEH-4374). Sapir, 06/12: a flake is fixed at
 * the root, so the retry only keeps one slow run from dropping a whole batch.
 *
 * Usage: npx vitest run --retry=1 --reporter=default --reporter=../scripts/ci/vitest-flaky-reporter.mjs
 * Env:   VITEST_FLAKY_OUT  path of the JSON array to write (unset: prints only)
 * Reads Vitest's reporter API (vitest 4): TestCase.diagnostic().flaky / retryCount.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative } from "node:path";

/** One entry per flaky test, in the shape flaky-to-linear.mjs --entries reads. */
export function entryFor(testCase, root = process.cwd()) {
  const d = testCase.diagnostic?.();
  if (!d || !d.flaky) return null;
  const file = relative(root, testCase.module?.moduleId ?? "") || "unknown";
  const line = testCase.location?.line ?? 0;
  const base = file.split("/").pop();
  return {
    kind: "vitest",
    key: line ? `${base}:${line}` : `${base}:${testCase.name}`,
    file,
    line,
    title: testCase.fullName ?? testCase.name,
    projects: [],
    error: `passed on attempt ${(d.retryCount ?? 1) + 1} (retry 1 in the merge queue)`,
  };
}

export default class FlakyReporter {
  constructor() {
    this.entries = [];
  }

  onInit(vitest) {
    this.root = vitest?.config?.root ?? process.cwd();
  }

  onTestCaseResult(testCase) {
    const e = entryFor(testCase, this.root);
    if (e) this.entries.push(e);
  }

  onTestRunEnd() {
    for (const e of this.entries) console.log(`::warning::flaky (passed only on retry): ${e.file} «${e.title}»`);
    const out = process.env.VITEST_FLAKY_OUT;
    if (out) {
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, JSON.stringify(this.entries, null, 2));
    }
  }
}
