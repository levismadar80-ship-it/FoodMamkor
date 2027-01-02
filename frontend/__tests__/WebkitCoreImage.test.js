/**
 * MEH-4716: the blocking WebKit job (`e2e-webkit-core` in
 * .github/workflows/e2e.yml) runs inside mcr.microsoft.com/playwright, so it
 * needs no apt download. The image carries one Playwright version's browsers.
 * When @playwright/test moves (Dependabot, a manual bump) and the tag stays,
 * the job downloads a new WebKit build on every run and the image's system
 * libraries may no longer match it. This fails until the tag follows the lock.
 *
 * Reads the workflow as text on purpose: nothing runs a workflow file in
 * vitest, and the tag is a config value (testing.md «A test runs the code»).
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const FRONTEND = path.resolve(__dirname, "..");
// WEBKIT_CORE_WORKFLOW points the check at a prepared copy (the patch-doc flow).
const WORKFLOW =
  process.env.WEBKIT_CORE_WORKFLOW || path.join(FRONTEND, "..", ".github", "workflows", "e2e.yml");
const LOCK = path.join(FRONTEND, "package-lock.json");

/** The text of one job, or null when the workflow has no such job. */
function jobText(yaml, jobId) {
  const start = yaml.indexOf(`\n  ${jobId}:\n`);
  if (start < 0) return null;
  const rest = yaml.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[A-Za-z0-9_-]+:\n/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

/** The image tags named on the `container:` line of one job. */
export function jobImageTags(yaml, jobId) {
  const job = jobText(yaml, jobId);
  if (job === null) return null;
  const line = job.split("\n").find((l) => /^ {4}container:/.test(l));
  if (!line) return [];
  return [...line.matchAll(/mcr\.microsoft\.com\/playwright:v([0-9][^'"\s-]*)-noble/g)].map((m) => m[1]);
}

describe("WebKit core image follows the lock (MEH-4716)", () => {
  it("e2e-webkit-core runs in the Playwright image of the locked version", () => {
    const lock = JSON.parse(fs.readFileSync(LOCK, "utf8"));
    const locked = lock.packages["node_modules/@playwright/test"].version;
    const tags = jobImageTags(fs.readFileSync(WORKFLOW, "utf8"), "e2e-webkit-core");
    expect(tags, "job e2e-webkit-core not found in e2e.yml").not.toBeNull();
    expect(tags).toEqual([locked]);
  });

  // MEH-3607: the image has no python3, and _redact-reporter.ts deletes the
  // whole report when its Python script cannot start, so a run that passed
  // failed on «No JSON report» (job 157668782376).
  it("sets up Python before the specs run", () => {
    const job = jobText(fs.readFileSync(WORKFLOW, "utf8"), "e2e-webkit-core");
    const python = job.search(/^ {8}uses: actions\/setup-python@/m);
    expect(python).toBeGreaterThan(-1);
    expect(python).toBeLessThan(job.indexOf("id: e2e-webkit-core-run"));
  });

  // MEH-4467: several PRs reading the one staging server emptied it, and this
  // blocking job went red on a PR that changed nothing on the pages it opened.
  it("gives a pull request, a push and a branch's manual run a backend of their own, never staging", () => {
    const job = jobText(fs.readFileSync(WORKFLOW, "utf8"), "e2e-webkit-core");
    const staging = job.split("\n").filter((l) => !/^\s*#/.test(l) && l.includes("up.railway.app"));
    expect(staging).toEqual([
      expect.stringContaining("(github.event_name == 'pull_request' || github.event_name == 'push' || github.ref != 'refs/heads/staging') && 'http://localhost:8080' ||"),
    ]);
    expect(job.indexOf("scripts/e2e/start-local-backend.sh")).toBeGreaterThan(-1);
  });

  // MEH-4467: which events bring their own backend is written three times in
  // this job (the queue, the address, the database) and twice in the Chromium
  // one. One that lags sends the tests to a backend with no database, or puts
  // them in staging's queue.
  it("the queue, the address and the database name the same events", () => {
    const yaml = fs.readFileSync(WORKFLOW, "utf8");
    const events = (line, job = jobText(yaml, "e2e-webkit-core")) => [...(job.match(line)?.[0] ?? "").matchAll(/event_name == '(\w+)'|ref != '([\w/]+)'/g)].map((m) => m[1] ?? `not ${m[2]}`);
    const address = events(/^ +E2E_API_URL: .*$/m);
    expect(address).toEqual(["pull_request", "push", "not refs/heads/staging"]);
    expect(events(/^ +group: .*$/m)).toEqual(address);
    expect(events(/^ +image: .*postgres.*$/m)).toEqual(address);
    const chromium = jobText(yaml, "e2e");
    expect(events(/^ +E2E_API_URL: .*$/m, chromium)).toEqual(address);
    expect(events(/^ +group: .*$/m, chromium)).toEqual(address);
    // The full WebKit run has no pull request and no push, so only the branch decides.
    const shadow = jobText(yaml, "e2e-webkit");
    expect(events(/^ +E2E_API_URL: .*$/m, shadow)).toEqual(["not refs/heads/staging"]);
    expect(events(/^ +group: .*$/m, shadow)).toEqual(["not refs/heads/staging"]);
    expect(shadow.match(/^ +NEXT_PUBLIC_API_URL: .*$/gm).map((l) => l.trim())).toEqual(Array(2).fill("NEXT_PUBLIC_API_URL: ${{ env.E2E_API_URL }}"));
    expect(shadow).toContain("run: nohup scripts/e2e/start-local-backend.sh");
  });

  it("reads the tag of the named job only (self-test)", () => {
    const yaml = [
      "jobs:",
      "  a:",
      "    container: ${{ x && 'mcr.microsoft.com/playwright:v1.2.3-noble' || '' }}",
      "  e2e-webkit-core:",
      "    runs-on: x",
      "    container: ${{ x && 'mcr.microsoft.com/playwright:v9.8.7-noble' || '' }}",
      "    steps: []",
      "  b:",
      "    container: mcr.microsoft.com/playwright:v0.0.1-noble",
      "",
    ].join("\n");
    expect(jobImageTags(yaml, "e2e-webkit-core")).toEqual(["9.8.7"]);
    expect(jobImageTags(yaml.replace(/ {4}container: .*9\.8\.7.*\n/, ""), "e2e-webkit-core")).toEqual([]);
    expect(jobImageTags(yaml, "missing")).toBeNull();
  });
});
