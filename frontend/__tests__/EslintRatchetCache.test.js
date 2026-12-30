import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

// MEH-4467 — an `eslint` run with no --cache deletes `.eslintcache`, ESLint's
// default cache file. CI kept the ratchet's results under that name, the next
// ratchet deleted them, and every PR run linted the whole site again.
const root = (path) => resolve(process.cwd(), "..", path);

it("refuses to keep its results under ESLint's default name", () => {
  const run = spawnSync(process.execPath, [root("scripts/checks/eslint-ratchet.mjs"), "--self-test"], {
    env: { ...process.env, ESLINT_CACHE_LOCATION: "/x/frontend/.eslintcache" },
    encoding: "utf8",
  });
  expect(run.status).toBe(1);
  expect(run.stderr).toContain("which the next eslint run deletes");
});

it("a PR reads the results where the staging job saves them, under the same key", () => {
  const read = (name) => readFileSync(root(`.github/workflows/${name}`), "utf8");
  const [pr, staging] = [read("pr-checks.yml"), read("lint-cache.yml")];
  const key = "eslint-${{ hashFiles('frontend/package-lock.json', 'frontend/eslint.config.*', 'frontend/eslint-rules/**') }}-";
  const path = "path: frontend/node_modules/.cache/eslint-ratchet";
  for (const file of [pr, staging]) {
    expect(file).toContain(`key: ${key}`);
    expect(file).toContain(path);
  }
});
