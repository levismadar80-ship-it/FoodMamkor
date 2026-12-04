/**
 * MEH-4088 — Next's prefetch inlining stays off (next.config.js explains why:
 * a small layout carrying a loading.js was bundled into the page response and
 * the site-wide blank loader showed on a slow phone). A config shape: nothing
 * in the unit suite runs the router, so the real exported config is read from
 * a child Node process (next.config.js cannot be required under jsdom, see
 * CspReportOnly.test.js). The behaviour is held by
 * e2e/flows/manual/nav-throttled.spec.ts.
 */
import { it, expect } from "vitest";
import { execFileSync } from "node:child_process";

const SCRIPT = `process.stdout.write("@@" + JSON.stringify(require("./next.config.js").experimental?.prefetchInlining ?? null));`;

it("next.config.js exports experimental.prefetchInlining === false", () => {
  const out = execFileSync(process.execPath, ["-e", SCRIPT], {
    cwd: process.cwd(),
    env: { ...process.env, NEXT_PUBLIC_API_URL: "https://example.test/api", VERCEL_ENV: "" },
    timeout: 60000,
    stdio: ["ignore", "pipe", "ignore"],
  }).toString();
  expect(JSON.parse(out.slice(out.indexOf("@@") + 2))).toBe(false);
});
