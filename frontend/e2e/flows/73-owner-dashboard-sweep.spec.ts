/**
 * Spec:     73-owner-dashboard-sweep
 * Purpose:  Walk every owner-dashboard page as a signed-in business owner and
 *           fail on the dead ends found by hand on 09/12 (MEH-4503): a page
 *           whose own reads answer 5xx or 403, a page that never leaves its
 *           loader, an error screen, and a session whose access token
 *           expired in the middle of the work. (The absurd insights percent
 *           of the same day is held by __tests__/InsightsPeriodChange.test.jsx:
 *           the demo owner has no views, so a sweep could never see it.)
 * Touches:  nothing — reads only (the seeded demo owner's pages and API).
 * Does NOT: check copy, layout or one tool in depth (each tool has its own
 *           spec); write anything (a sweep that saves would move the shared
 *           demo owner under every other spec).
 * Related:  flows/_owner-sweep.ts (page list and checks, shared with golden/08) ·
 *           lib/business-features.js (the page list is read from it, so a new
 *           dashboard page is swept without editing this file) ·
 *           flows/25-role-reachability.spec.ts (skipUnlessProvisioned, copied)
 *           · lib/rescue.js (rescueBagsEnabled: a build flag; the E2E build
 *           has it off, staging on).
 * History:  MEH-4503 (creation, after the persona walkthrough of 09/12).
 */
import { test, expect } from "./_cloudinary-stub";
import fs from "node:fs";
import path from "node:path";
import {
  FLAGGED,
  OWNER_FRAME,
  PAGES,
  barePath,
  buildHasFlagOn,
  expectedLanding,
  settled,
  watchFailedReads,
} from "./_owner-sweep";

// The seeded demo owner every CI run provisions (global-setup.ts).
const AUTH_FILE = path.join("e2e", ".auth", "producer.json");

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

test.describe("owner dashboard sweep (MEH-4503)", () => {
  test("the page list is read from the registry, not empty", () => {
    // Control: if the import broke, every per-page test below would be zero tests.
    expect(PAGES).toContain("/producer/dashboard");
    expect(PAGES).toContain("/producer/dashboard/insights");
    expect(PAGES.length).toBeGreaterThan(10);
  });

  test("flagged pages are known: rescue and its sub-pages", () => {
    // Control: if the registry stopped marking rescue as flagged, a build with
    // the pilot off would turn its three pages red here for no product reason.
    expect(Object.keys(FLAGGED)).toEqual(
      expect.arrayContaining(["/producer/dashboard/rescue", "/producer/dashboard/rescue/schedule"]),
    );
  });

  for (const route of PAGES) {
    test(`${route} opens with no failed read and no error screen`, async ({ page, request, baseURL }) => {
      const failed = watchFailedReads(page, new URL(baseURL ?? page.url()).origin);
      if (FLAGGED[route] && !(await buildHasFlagOn(request, FLAGGED[route]))) {
        // The pilot is off in this build: the page must be the not-found page
        // (StatusPage eyebrow «404»; a streamed notFound() answers 200, so the
        // status code cannot tell), like the tool's public page, not a crash
        // or a half-open tool.
        await page.goto(route);
        await expect(page.locator("main").first(), `${route} with the pilot off`).toContainText("404", {
          timeout: 20_000,
        });
        expect(failed, `failed reads on ${route}`).toEqual([]);
        return;
      }
      await page.goto(route);
      await settled(page);
      // Still on that page, inside the owner frame. Without these a visitor who
      // is not an owner passes: she is sent elsewhere with no failed read and no
      // error text (control run 09/12 with the consumer state: 3/3 green).
      // The preview alone sends an approved owner to her public page.
      const lands = await expectedLanding(page, route);
      await expect.poll(() => barePath(page)).toBe(lands.path);
      if (lands.inFrame) await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
      await expect(page.locator("main").first()).not.toContainText(/משהו השתבש|שגיאה בטעינה/);
      expect(failed, `failed reads on ${route}`).toEqual([]);
    });
  }

  test("an access token that expired mid-session is renewed, not a sign-out", async ({ page }) => {
    // MEH-4503: the access token lives 15 minutes (config.py). An owner who
    // leaves a form open past that must come back to her dashboard, not /login.
    // The refresh rotates the cookie of this test's own context only: the
    // shared producer.json keeps its old refresh token, which stays valid (no
    // reuse detection, routers/auth.py refresh_token checks signature, user
    // and token_version only), so other specs are not signed out.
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
    await expect.poll(() => barePath(page)).toBe("/producer/dashboard/edit");
    await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
  });
});
