/**
 * Module:   PlaywrightTraceGuard
 * Purpose:  Keep a trace of the FIRST failed attempt of every E2E test, so a
 *           flaky test (passes on retry) reaches a thread with the evidence of
 *           its failure, not only of the retry that passed (MEH-4450).
 * Does NOT: run Playwright. It reads the exported config object, which is the
 *           one place the mode is set (testing.md: a config shape is read).
 * History:  MEH-4450 (creation). The old value, «on-first-retry», traced only
 *           the retry; register-producer.spec.ts:142 failed on PR #6070 with a
 *           20 s hang and no trace of the failing attempt.
 */
import { describe, it, expect, vi } from "vitest";
import config from "../playwright.config";

/** Modes that record the first attempt and keep it when it fails. */
const KEEPS_FIRST_FAILURE = ["retain-on-first-failure", "retain-on-failure"];

const modeOf = (trace) => (typeof trace === "string" ? trace : trace?.mode);

describe("Playwright trace (MEH-4450)", () => {
  it("records the first attempt, so a flaky test's failure has a trace", () => {
    const mode = modeOf(config.use?.trace);
    expect(KEEPS_FIRST_FAILURE).toContain(mode);
  });

  it("keeps DOM snapshots in the trace — they are what a root fix reads", () => {
    const trace = config.use?.trace;
    const snapshots = typeof trace === "object" ? trace.snapshots !== false : true;
    expect(snapshots).toBe(true);
  });

  // Forward guard: no project sets `trace` today (MEH-4450).
  it("no project overrides the trace back to a retry-only mode", () => {
    const overridden = (config.projects ?? [])
      .filter((project) => project.use && "trace" in project.use)
      .filter((project) => !KEEPS_FIRST_FAILURE.includes(modeOf(project.use.trace)))
      .map((project) => project.name);
    expect(overridden).toEqual([]);
  });

  // MEH-3607: a trace holds every header, cookie and body, and the repo is
  // public. Reporter order matters: html and blob copy the trace, so the
  // redactor must come before them.
  it("cleans secrets out of traces before any other CI reporter sees them", async () => {
    vi.stubEnv("CI", "1");
    vi.resetModules();
    const { default: ciConfig } = await import("../playwright.config");
    vi.unstubAllEnvs();
    expect(ciConfig.reporter[0][0]).toBe("./e2e/_redact-reporter.ts");
  });
});
