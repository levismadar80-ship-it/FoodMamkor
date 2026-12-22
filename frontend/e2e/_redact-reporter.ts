/**
 * Module:   _redact-reporter
 * Purpose:  Clean secrets out of what CI uploads from a Playwright run. The repo
 *           is public, so an uploaded trace or report is public too (MEH-3607).
 *           Twice: each test's files the moment it ends, so a cancelled job has
 *           no raw trace to upload, and the finished html / json / blob reports
 *           on exit, which hold step titles, errors and stdout of their own.
 * Does NOT: decide what a secret is: scripts/ci/redact_trace_secrets.py does.
 *           It does not touch images or video.
 * Related:  playwright.config.ts (first in the CI reporter list) ·
 *           __tests__/RedactReporter.test.js (a real run) · tests/test_meh3607_redact_traces.py
 * History:  MEH-3607 (creation). playwright-redactor (npm) cleans traces only,
 *           after the whole run, and not the reports.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const SCRIPT = path.join(__dirname, "..", "..", "scripts", "ci", "redact_trace_secrets.py");
/** Where playwright.config.ts has the reporters write. */
const REPORT_DIRS = ["playwright-report", "blob-report"];

function redact(targets: string[]): void {
  if (!targets.length) return;
  try {
    execFileSync("python3", [SCRIPT, ...targets], { stdio: ["ignore", "inherit", "inherit"] });
  } catch (error) {
    // The script deletes what it cannot clean. If it never started (no
    // python3) or died, the rest is still raw, so none of it may stay.
    for (const target of targets) fs.rmSync(target, { recursive: true, force: true });
    // The code only (ENOENT: no python3): the message holds the paths it was given.
    const why = (error as NodeJS.ErrnoException).code ?? "the script failed";
    console.error(`[redact] some test output could not be cleaned and was removed: ${why} (MEH-3607).`);
  }
}

export default class RedactReporter implements Reporter {
  private readonly root: string;

  constructor(options: { root?: string } = {}) {
    this.root = options.root ?? path.join(__dirname, "..");
  }

  printsToStdio(): boolean {
    return false;
  }

  onTestEnd(_test: TestCase, result: TestResult): void {
    redact(
      result.attachments
        .filter((a) => a.path && !/^(image|video)\//.test(a.contentType))
        .map((a) => a.path as string),
    );
  }

  /** Playwright calls this after every reporter has written its report. */
  async onExit(): Promise<void> {
    redact(REPORT_DIRS.map((dir) => path.join(this.root, dir)).filter((dir) => fs.existsSync(dir)));
  }
}
