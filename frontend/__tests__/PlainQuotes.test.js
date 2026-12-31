/**
 * No angle quotes («…») in the frontend's own strings and JSX text
 * (Sapir 31/12/2026, docs/COPY_STYLE.md §8). The message files and the server
 * are read by scripts/checks/plain-quotes-guard.sh; this half needs TypeScript.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { expect, it } from "vitest";

it("the frontend code has no angle quotes in text a person reads", () => {
  const root = path.resolve(__dirname, "../..");
  const run = spawnSync("node", ["scripts/codemods/plain_quotes.mjs", "--check"], { cwd: root, encoding: "utf8" });
  expect(run.stderr).toBe("");
  expect(run.stdout.trim(), "fix: python3 scripts/codemods/plain_quotes.py").toBe("");
  expect(run.status).toBe(0);
});
