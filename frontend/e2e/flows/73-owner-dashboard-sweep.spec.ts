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
 * Related:  lib/business-features.js (the page list is read from it, so a new
 *           dashboard page is swept without editing this file) ·
 *           flows/25-role-reachability.spec.ts (skipUnlessProvisioned, copied)
 *           · lib/rescue.js (rescueBagsEnabled: a build flag; the E2E build
 *           has it off, staging on).
 * History:  MEH-4503 (creation, after the persona walkthrough of 09/12).
 */
import { test, expect, type Page, type APIRequestContext } from "./_cloudinary-stub";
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

/**
 * Pages of a tool behind a build flag (`flag` in the registry), with their
 * sub-pages. With the flag off the page is notFound() by design (rescue in the
 * E2E build), so the sweep reads the flag from the build itself: the public
 * page of the same tool, gated by the same flag.
 */
const FLAGGED: Record<string, string> = {};
for (const f of BUSINESS_FEATURES) {
  if (typeof f.flag === "function" && f.dashboard?.href) FLAGGED[f.dashboard.href] = "/rescue";
}
for (const [sub, parent] of Object.entries(DASHBOARD_SUBPAGES)) {
  if (FLAGGED[parent]) FLAGGED[sub] = FLAGGED[parent];
}

async function buildHasFlagOn(request: APIRequestContext, publicPage: string): Promise<boolean> {
  const res = await request.get(publicPage, { maxRedirects: 5 });
  return res.status() !== 404;
}

/** The path without a locale prefix, so /he/producer/x and /producer/x match. */
const barePath = (page: Page): string => new URL(page.url()).pathname.replace(/^\/(he|en)(?=\/|$)/, "") || "/";
// REUSES: flows/25-role-reachability.spec.ts PRODUCER_NAV — only the owner
// dashboard layout renders this link.
const OWNER_FRAME = 'a[href$="/producer/dashboard/edit"]';

/**
 * The page's own API reads that failed while it loaded: same origin as the
 * site, path under /api/. A third-party host whose path has /api/ in it is not
 * ours. 429 is the shared CI IP hitting a rate limit (testing-specs.md), not
 * the page: it is noted on the test, never failed.
 */
function watchFailedReads(page: Page, origin: string): string[] {
  const failed: string[] = [];
  page.on("response", (res) => {
    const u = new URL(res.url());
    if (u.origin !== origin || !u.pathname.startsWith("/api/")) return;
    const s = res.status();
    const line = `${s} ${res.request().method()} ${u.pathname}`;
    if (s === 429) {
      test.info().annotations.push({ type: "rate-limited", description: line });
      return;
    }
    // 401 is the token refresh doing its job; 404 can be an honest «none yet».
    if (s >= 500 || s === 403) failed.push(line);
  });
  return failed;
}

async function settled(page: Page): Promise<void> {
  const main = page.locator("main").first();
  await expect(main).toBeVisible({ timeout: 20_000 });
  // A loader that never ends is a dead end too. Every loader carries one of
  // these (Skeleton.jsx sets aria-busy; route loaders data-route-loader,
  // frontend.md MEH-3878), so no copy is matched.
  // Only a loader on screen counts: a closed disclosure may hold one that
  // waits for the owner to open it (the sign-ups row of an event).
  await expect(
    main.locator('[aria-busy="true"], [data-route-loader]').filter({ visible: true }),
  ).toHaveCount(0, { timeout: 20_000 });
}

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
      await expect.poll(() => barePath(page)).toBe(route);
      await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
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
