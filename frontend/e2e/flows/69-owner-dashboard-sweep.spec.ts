/**
 * Spec:     69-owner-dashboard-sweep
 * Purpose:  Walk every owner-dashboard page as a signed-in business owner and
 *           fail on the dead ends found by hand on 09/12 (MEH-4503): a page
 *           whose own reads answer 5xx or 403, a page that never leaves its
 *           loader, an error screen, an absurd percent in insights, and a
 *           session whose access token expired in the middle of the work.
 * Touches:  nothing — reads only (the seeded demo owner's pages and API).
 * Does NOT: check copy, layout or one tool in depth (each tool has its own
 *           spec); write anything (a sweep that saves would move the shared
 *           demo owner under every other spec).
 * Related:  lib/business-features.js (the page list is read from it, so a new
 *           dashboard page is swept without editing this file) ·
 *           flows/25-role-reachability.spec.ts (skipUnlessProvisioned, copied)
 *           · components/producer/PeriodChange.jsx (the percent rule).
 * History:  MEH-4503 (creation, after the persona walkthrough of 09/12).
 */
import { test, expect, type Page } from "./_cloudinary-stub";
import fs from "node:fs";
import path from "node:path";
import {
  BUSINESS_FEATURES,
  DASHBOARD_FRAME_PAGES,
  DASHBOARD_SUBPAGES,
} from "../../lib/business-features.js";

// SWEEP_OWNER_STATE: another owner's storageState (a golden persona, the weekly
// run); the default is the seeded demo owner every CI run provisions.
const AUTH_FILE = process.env.SWEEP_OWNER_STATE || path.join("e2e", ".auth", "producer.json");

// REUSES: flows/25-role-reachability.spec.ts skipUnlessProvisioned — skip only
// when the fixture is missing AND the password is unset, so a set password with
// a missing fixture still fails loud.
// eslint-disable-next-line playwright/no-skipped-test -- gated on the target's provisioning (fixture + env), which the product cannot move
test.skip(
  !fs.existsSync(AUTH_FILE) && !process.env.DEMO_OWNER_PASSWORD,
  "no e2e/.auth/producer.json and DEMO_OWNER_PASSWORD is unset — global-setup " +
    "does not provision the owner on this target (see e2e/CLAUDE.md, MEH-999).",
);
test.use({ storageState: AUTH_FILE });

/** Every dashboard page an owner can open without an id in the path. */
function dashboardPages(): string[] {
  const fromTools = BUSINESS_FEATURES.map((f) => f.dashboard?.href).filter(Boolean) as string[];
  const all = [
    ...Object.keys(DASHBOARD_FRAME_PAGES),
    ...fromTools,
    ...Object.keys(DASHBOARD_SUBPAGES),
  ];
  // An id route needs a row of the owner's own; a redirect stub is not a page.
  return [...new Set(all)].filter(
    (p) => !p.includes("[") && DASHBOARD_FRAME_PAGES[p as keyof typeof DASHBOARD_FRAME_PAGES] !== "redirect → insights",
  );
}

const PAGES = dashboardPages();
// REUSES: flows/25-role-reachability.spec.ts PRODUCER_NAV — only the owner
// dashboard layout renders this link.
const OWNER_FRAME = 'a[href$="/producer/dashboard/edit"]';

/** The page's own API reads that failed while it loaded. */
function watchFailedReads(page: Page): string[] {
  const failed: string[] = [];
  page.on("response", (res) => {
    const url = res.url();
    if (!url.includes("/api/")) return;
    const s = res.status();
    // 401 is the token refresh doing its job; 404 can be an honest «none yet».
    if (s >= 500 || s === 403) failed.push(`${s} ${res.request().method()} ${new URL(url).pathname}`);
  });
  return failed;
}

async function settled(page: Page): Promise<void> {
  const main = page.locator("main").first();
  await expect(main).toBeVisible({ timeout: 20_000 });
  // A loader that never ends is a dead end too.
  await expect(main).not.toContainText(/טוען|טעינת נתונים/, { timeout: 20_000 });
}

test.describe("owner dashboard sweep (MEH-4503)", () => {
  test("the page list is read from the registry, not empty", () => {
    // Control: if the import broke, every per-page test below would be zero tests.
    expect(PAGES).toContain("/producer/dashboard");
    expect(PAGES).toContain("/producer/dashboard/insights");
    expect(PAGES.length).toBeGreaterThan(10);
  });

  for (const route of PAGES) {
    test(`${route} opens with no failed read and no error screen`, async ({ page }) => {
      const failed = watchFailedReads(page);
      await page.goto(route);
      await settled(page);
      // Still on that page, inside the owner frame. Without these a visitor who
      // is not an owner passes: she is sent elsewhere with no failed read and no
      // error text (control run 09/12 with the consumer state: 3/3 green).
      await expect(page).toHaveURL(new RegExp(`${route.replace(/\//g, "\\/")}(\\?|#|$)`));
      await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
      await expect(page.locator("main").first()).not.toContainText(/משהו השתבש|שגיאה בטעינה/);
      expect(failed, `failed reads on ${route}`).toEqual([]);
    });
  }

  test("insights never shows a four-figure percent", async ({ page }) => {
    // MEH-4503: 1 view → 713 views read «+71,200%». Under 10 before, the line
    // shows the earlier count instead (PeriodChange.jsx SMALL_BASE).
    await page.goto("/producer/dashboard/insights");
    await settled(page);
    const text = await page.locator("main").first().innerText();
    expect(text).not.toMatch(/\d{1,3}(,\d{3})+\s*%|\d{4,}\s*%/);
  });

  test("an access token that expired mid-session is renewed, not a sign-out", async ({ page }) => {
    // MEH-4503: the access token lives 15 minutes (config.py). An owner who
    // leaves a form open past that must come back to her dashboard, not /login.
    await page.goto("/producer/dashboard");
    await settled(page);
    await page.evaluate(() => {
      const t = localStorage.getItem("token") ?? "";
      localStorage.setItem("token", `${t.slice(0, -6)}AAAAAA`);
    });
    const refreshed = page.waitForResponse(
      (r) => r.url().includes("/auth/refresh") && r.request().method() === "POST",
      { timeout: 20_000 },
    );
    await page.goto("/producer/dashboard/edit");
    expect((await refreshed).status()).toBe(200);
    await settled(page);
    await expect(page).toHaveURL(/\/producer\/dashboard\/edit/);
    await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
  });
});
