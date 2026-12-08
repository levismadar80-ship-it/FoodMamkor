/**
 * Module:   slow-finds/setup
 * Purpose:  Opt-in probe: log every findBy* / waitFor that took longer than
 *           MIN_MS (400 of the 1000 ms budget), with its test.
 * Touches:  appends to LOG (/tmp/slow-finds.log). Both are constants, not env
 *           vars: edit them here (no new env var for a dev-only probe).
 * Does NOT: fail anything. A time-based gate would itself flake; this is the
 *           measurement that finds the next near-budget wait before CI does.
 * Related:  scripts/slow-finds/vitest.config.mjs · .claude/rules/testing.md
 *           «vitest: a findBy* spends its 1 s on the work» · MEH-4431.
 */
import "@testing-library/react"; // RTL configures its own asyncWrapper on import; wrap after it
import { configure, getConfig } from "@testing-library/dom";
import { expect } from "vitest";
import fs from "node:fs";

const MIN_MS = 400;
const LOG = "/tmp/slow-finds.log";
const inner = getConfig().asyncWrapper;

configure({
  asyncWrapper: async (cb) => {
    const t0 = performance.now();
    try {
      return await inner(cb);
    } finally {
      const ms = Math.round(performance.now() - t0);
      if (ms >= MIN_MS) {
        const { testPath = "", currentTestName = "" } = expect.getState();
        fs.appendFileSync(LOG, `${ms}\t${testPath.split("__tests__/")[1]}\t${currentTestName}\n`);
      }
    }
  },
});
