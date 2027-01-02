/**
 * MEH-4467: e2e/after-landing.txt lists the specs that run on the staging
 * server after a landing. Playwright treats each line as a filter, so a renamed
 * spec would drop out in silence, and a spec that needs a backend of its own
 * skips on staging and still reads as a pass.
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "..");
const listed = (name) =>
  fs
    .readFileSync(path.join(ROOT, "e2e", name), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

describe("e2e/after-landing.txt (MEH-4467)", () => {
  const specs = listed("after-landing.txt");

  it.each(specs)("%s exists and runs on the staging server", (spec) => {
    expect(spec).toMatch(/^e2e\/flows\/.+\.spec\.ts$/);
    expect(fs.readFileSync(path.join(ROOT, spec), "utf8")).not.toMatch(/\bLOCAL_BACKEND\b/);
  });

  // The four paths Sapir approved on 30/12/2026, one spec of each by name.
  it.each([
    ["search", "e2e/flows/17-producers-search.spec.ts"],
    ["order", "e2e/flows/04-whatsapp-click.spec.ts"],
    ["login", "e2e/flows/30-login-journey-c.spec.ts"],
    ["dashboard", "e2e/flows/manual/dashboard-shell.spec.ts"],
  ])("%s is on the list, and the iPhone job runs it too", (_path, spec) => {
    expect(specs).toContain(spec);
    expect(listed("webkit-core.txt")).toContain(spec);
  });
});
