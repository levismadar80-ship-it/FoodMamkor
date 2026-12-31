/**
 * MEH-997 — admin recipes moderation queue exists and works.
 *
 * Regression tripwire for the MEH-997 seed bug class: the recipes
 * backend (admin_recipes.py, MEH-589) shipped with NO admin frontend —
 * a producer's recipe sat in `producer_recipes` (pending, unpublished)
 * with no surface that could show it. This spec fails if /admin/recipes
 * ever 404s again, loses its sidebar link, or its tabs stop querying
 * the moderation_status filter.
 *
 * Signed in as the demo admin global-setup logs in once (admin.json). Until
 * 29/12/2026 it waited for SMOKE_ADMIN_* variables that no E2E job passes, so
 * it was skipped in every run. The MEH-327 binding note that lived here now lives in
 * e2e/auth-fixture.ts, because it governs flows/19 and 22 as well and its
 * absence from those two is what made a token-only reuse look correct.
 */
import { test, expect } from "./_cloudinary-stub";
import { fixturePath } from "../auth-fixture";
import { notProvisioned } from "./_every-page";

const noAdmin = notProvisioned("admin");

test.describe("Admin recipes moderation queue (MEH-997)", () => {
  // Loads the cookie jar as well as localStorage — see e2e/auth-fixture.ts for
  // why the cookie is not optional (_check_fingerprint, auth.py:211-230).
  test.use({ storageState: fixturePath("admin") });

  // eslint-disable-next-line playwright/no-skipped-test -- skips only where global-setup had no admin password to log in with (a fork)
  test.skip(noAdmin !== null, noAdmin ?? "");

  test("admin can open /admin/recipes, see the queue and switch tabs", async ({
    page,
  }, testInfo) => {
    test.skip(
      testInfo.project.name !== "desktop",
      "Admin sidebar assertions are desktop-project-only (mirrors spec 19)",
    );

    // The sidebar reads the queue counts off /admin/dashboard; the nav
    // assertions below run only once that response has landed, so they
    // never read the "counts unknown ⇒ every queue listed" loading state.
    const dashboard = page.waitForResponse(
      (res) => res.url().includes("/api/admin/dashboard") && res.status() === 200,
    );
    await page.goto("/admin/recipes");

    // The page exists (no 404 / no redirect back to /login) and renders.
    await expect(page.getByTestId("admin-recipes-title")).toBeVisible({
      timeout: 15_000,
    });

    // Default tab (pending) shows either real rows or the empty state —
    // both prove the queue read the admin_recipes list endpoint.
    const row = page.getByTestId("admin-recipes-row").first();
    const empty = page.getByTestId("admin-recipes-empty");
    await expect(row.or(empty)).toBeVisible({ timeout: 15_000 });

    // MEH-2359: the «מתכונים» nav entry is count-gated everywhere EXCEPT on
    // its own page — `visibleQueues()` keeps the queue the admin is standing
    // on, so here the link is present in both states and what the count
    // gates is the pill: rows on the pending tab ⇒ a «N פריטים לאישור» pill,
    // empty ⇒ no pill. Dropping the keep-active clause makes the empty case
    // lose the link (red); dropping the count gate makes the empty case grow
    // a pill (red). The stubbed 3-count + off-page cases live in
    // manual/admin-recipes-kebab (MT:MEH-997:3 and the 0-pending case).
    await dashboard;
    const navRecipes = page
      .locator('aside nav a[href*="/admin/recipes"]')
      .locator("visible=true");
    await expect(navRecipes).toHaveCount(1);
    await expect(navRecipes).toHaveAttribute("aria-current", "page");
    const pill = navRecipes.locator('[aria-label$="לאישור"]');
    if (await row.isVisible()) {
      await expect(pill).toHaveCount(1);
    } else {
      await expect(pill).toHaveCount(0);
    }

    // Tab switch re-queries with the moderation_status filter.
    const [listRequest] = await Promise.all([
      page.waitForRequest(
        (req) =>
          req.url().includes("/admin/recipes") &&
          req.url().includes("moderation_status=approved"),
      ),
      page.getByTestId("admin-recipes-tab-approved").click(),
    ]);
    expect(listRequest).toBeTruthy();
    await expect(row.or(empty)).toBeVisible({ timeout: 15_000 });
  });
});
