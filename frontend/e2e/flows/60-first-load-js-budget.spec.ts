import type { Page } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { test, expect } from "./_cloudinary-stub";

/**
 * MEH-4277 — the JavaScript a phone downloads before the page has loaded.
 *
 * Every byte here competes with the hero photo on a slow phone, so it moves
 * LCP. It grew without anyone seeing it: the Sentry SDK (~170 KB gzip) and
 * framer-motion's animation features (~30 KB) sat in the first load of every
 * page, and the only weight check was the Lighthouse budget in
 * post-deploy-checks.yml, which runs AFTER a release, on production, with
 * ~10% slack. This spec measures it on the PR, against the build CI starts.
 *
 * Two checks:
 *   1. A budget per page (gzip KB of /_next/static/*.js answered before the
 *      `load` event). The numbers are a ratchet: measured, plus ~5%. A PR that
 *      makes a page lighter lowers its line; raising one needs a reason in the
 *      PR body (what was added, why it can't load after the page).
 *   2. Libraries that must never be in the first load, by a string only that
 *      library ships. Each has its own lazy loader already.
 *
 * gzip is computed here from the body, so the number does not depend on the
 * server's compression setting.
 *
 * Shown failing (04/12, local `next start`): staging fe08025 shipped 589 KB on
 * /he with the Sentry marker in a first-load chunk; this branch 461 KB and no
 * marker. With only BottomNav's `motion.div` put back, all three pages go red
 * (490.7 / 455.3 / 458.0 against the budgets of that day, 485 / 447 / 450).
 */

// gzip KB before `load`. Ratchet: lower when a page gets lighter.
const BUDGET_KB: Record<string, number> = {
  // Measured 25/12 (local `next start`): 419.7 on /map, 423.1 on /producers, down
  // from 444.9 and 448.3 once each page got only the response schemas it reads
  // (scripts/split-generated.mjs, MEH-4467). /he still carries its 04/12 line.
  "/he": 485,
  "/he/map": 436,
  "/he/producers": 440,
};

const MIN_PLAUSIBLE_KB = 150;

// A string that only this library's code contains, and where it loads instead.
const NEVER_FIRST_LOAD = [
  { lib: "@sentry/browser", marker: "sentry.javascript.", loader: "instrumentation-client.js (after load)" },
  { lib: "posthog-js", marker: "persistence_name", loader: "lib/analytics.js (on first event)" },
  // A key of the forms' limits. They sat in the file every page loads until 29/12 (MEH-4467).
  { lib: "the forms' limits", marker: "AdminOrdersOnBehalfIn", loader: "lib/server-form-constants.json, read by a form or an opened window" },
];

type Chunk = { url: string; gzKb: number; body: string };

async function firstLoadJs(page: Page, path: string): Promise<Chunk[]> {
  const pending: Promise<Chunk | null>[] = [];
  let loaded = false;
  page.on("response", (res) => {
    const url = res.url();
    if (loaded || !url.includes("/_next/static/") || !url.endsWith(".js")) return;
    pending.push(
      res.body().then(
        (buf) => ({ url: url.split("/").pop() || url, gzKb: gzipSync(buf).length / 1024, body: buf.toString("utf8") }),
        () => null,
      ),
    );
  });
  await page.goto(path, { waitUntil: "load" });
  loaded = true;
  const read = await Promise.all(pending);
  const chunks = read.filter((c): c is Chunk => c !== null);
  // A body that could not be read would drop out of the total unseen.
  expect(read.length - chunks.length, `JS responses on ${path} whose body could not be read`).toBe(0);
  return chunks;
}

for (const [path, budget] of Object.entries(BUDGET_KB)) {
  test(`first-load JS on ${path} stays within its budget, without the lazy libraries`, async ({ page }, info) => {
    const chunks = await firstLoadJs(page, path);
    const total = chunks.reduce((sum, c) => sum + c.gzKb, 0);
    // React + Next alone are well over 100 KB: less means the listener missed
    // the load, not that the page got light.
    expect(total, `only ${total.toFixed(1)} KB measured on ${path}: the measurement did not run`).toBeGreaterThan(MIN_PLAUSIBLE_KB);
    info.annotations.push({ type: "first-load-js", description: `${path}: ${total.toFixed(1)} KB gzip in ${chunks.length} files` });
    for (const { lib, marker, loader } of NEVER_FIRST_LOAD) {
      const hit = chunks.find((c) => c.body.includes(marker));
      expect(hit?.url, `${lib} is in the first load of ${path}; it belongs in ${loader}`).toBeUndefined();
    }
    expect(total, `${path} ships ${total.toFixed(1)} KB gzip of JS before load (budget ${budget})`).toBeLessThanOrEqual(budget);
  });
}
