/**
 * Module:   _redact-reporter
 * Purpose:  Clean the secrets out of each test's trace the moment the test ends,
 *           before the html and blob reporters copy it and CI uploads it. The
 *           repo is public, so an uploaded trace is public too (MEH-3607).
 *           The same for text the reports hold themselves: a step is titled
 *           with the value it typed («Fill "<password>"»).
 * Does NOT: touch images or video.
 * Paired:   SECRET_NAME, MIN_LENGTH and JWT are the same rule as in
 *           scripts/ci/redact_trace_secrets.py, held by the pytest below.
 * Related:  playwright.config.ts (first in the CI reporter list) ·
 *           __tests__/PlaywrightTraceGuard.test.js · tests/test_meh3607_redact_traces.py
 * History:  MEH-3607 (creation). playwright-redactor (npm) does the same after
 *           the run; per test means a cancelled job uploads nothing uncleaned.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Reporter, TestCase, TestError, TestResult, TestStep } from "@playwright/test/reporter";

const SCRIPT = path.join(__dirname, "..", "..", "scripts", "ci", "redact_trace_secrets.py");

const SECRET_NAME = /(SECRET|PASSWORD|TOKEN|KEY)$/;
const MIN_LENGTH = 6;
const JWT = /eyJ[A-Za-z0-9_-]{5,}\.eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]+/g;

const SECRETS = Object.entries(process.env)
  .filter(([name, value]) => SECRET_NAME.test(name) && (value ?? "").trim().length >= MIN_LENGTH)
  .map(([, value]) => (value as string).trim())
  .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
  .sort((a, b) => b.length - a.length);

function clean(text: string): string {
  return SECRETS.reduce((t, s) => t.split(s).join("[redacted]"), text).replace(JWT, "[redacted]");
}

function cleanError(error: TestError | undefined): void {
  if (!error) return;
  if (error.message) error.message = clean(error.message);
  if (error.stack) error.stack = clean(error.stack);
  if (error.snippet) error.snippet = clean(error.snippet);
  if (error.value) error.value = clean(error.value);
}

export default class RedactReporter implements Reporter {
  printsToStdio(): boolean {
    return false;
  }

  // Changed in place, before the reporters after this one read the same objects.
  onStepBegin(_test: TestCase, _result: TestResult, step: TestStep): void {
    step.title = clean(step.title);
    // The blob report also keeps the call's arguments, which are not in the
    // public type: { value: "<password>" }.
    const args = (step as { params?: Record<string, unknown> }).params ?? {};
    for (const [key, value] of Object.entries(args)) {
      if (typeof value === "string") args[key] = clean(value);
    }
  }

  onStepEnd(_test: TestCase, _result: TestResult, step: TestStep): void {
    cleanError(step.error);
  }

  onTestEnd(_test: TestCase, result: TestResult): void {
    result.errors.forEach(cleanError);
    for (const a of result.attachments) {
      if (a.body && !/^(image|video)\//.test(a.contentType)) {
        a.body = Buffer.from(clean(a.body.toString("utf8")));
      }
    }
    const files = result.attachments
      .filter((a) => a.path && !/^(image|video)\//.test(a.contentType))
      .map((a) => a.path as string);
    if (!files.length) return;
    try {
      execFileSync("python3", [SCRIPT, ...files], { stdio: ["ignore", "inherit", "inherit"] });
    } catch {
      // The script deletes what it cannot clean. If it never started (no
      // python3), the files are still raw, so none of them may stay.
      for (const file of files) fs.rmSync(file, { force: true });
      console.error("[redact] some test output could not be cleaned and was removed (MEH-3607).");
    }
  }
}
