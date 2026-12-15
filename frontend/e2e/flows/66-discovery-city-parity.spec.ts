import { test, expect } from "./_cloudinary-stub";
import type { Page, TestInfo } from "@playwright/test";
import { hydrated } from "./_hydrated";

/**
 * MEH-3080 (Sapir 15/12, «יש הרבה חוסר תיאום… איך אף בדיקה לא עלתה על זה»):
 * the phone got one city control in the top bar, and the desktop kept four
 * forms of its own (home «עיר ומשלוח» opening another panel, a typed field on
 * /map, nothing on /producers). 69-viewport-parity compares the two widths,
 * but only inside <main>: the top bar, where the phone keeps its city button,
 * is out of it, and its allowlist had a row for each desktop city form.
 *
 * This spec is the cross-width check: on each discovery page, at the width the
 * project runs, there is exactly ONE visible city control, it opens the same
 * location dialog, and the dialog's title is the same on every page. Run under
 * both the desktop and the mobile project, it fails when either width grows a
 * second form or loses the shared one.
 */

const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"] as const;
const isDesktop = (info: TestInfo) => info.project.name === "desktop";

/** The one city control each width shows (DiscoveryEntryRow on desktop; on the phone the header button, or the hero row on the home page). */
function cityControl(page: Page, info: TestInfo) {
  return isDesktop(info)
    ? page.locator('[data-testid$="-bar-location"]:visible')
    : page.locator(':is([data-testid="header-home-location"],[data-testid="header-discovery-location"],[data-testid="home-entry-location"]):visible');
}

/** Retired desktop forms: none may come back beside the shared row. */
const LEGACY = ["#map-city-search-desktop", '[data-testid="home-location-control"]'];

test.describe("discovery pages: one city control, one dialog, at every width", () => {
  const titles = new Map<string, string>();

  for (const route of ROUTES) {
    test(`${route}: one city control opens the location dialog`, async ({ page }, info) => {
      await page.goto(route);
      const control = cityControl(page, info);
      await expect(control, "exactly one visible city control").toHaveCount(1, { timeout: 20_000 });
      for (const legacy of LEGACY) await expect(page.locator(`${legacy}:visible`), `retired control ${legacy}`).toHaveCount(0);
      await hydrated(control, `${route} city control`);
      await control.click();
      const dialog = page.locator('[role="dialog"][aria-labelledby="location-modal-title"]');
      await expect(dialog).toBeVisible();
      const title = (await page.locator("#location-modal-title").innerText()).trim();
      expect(title.length, "the dialog has a title").toBeGreaterThan(0);
      titles.set(route, title);
    });
  }

  test("the dialog reads the same on every page", async ({ page }, info) => {
    // Run on its own (retry, --grep) the map is empty: measure it here instead.
    for (const route of ROUTES.filter((r) => !titles.has(r))) {
      await page.goto(route);
      const control = cityControl(page, info);
      await expect(control).toHaveCount(1, { timeout: 20_000 });
      await hydrated(control, `${route} city control`);
      await control.click();
      titles.set(route, (await page.locator("#location-modal-title").innerText()).trim());
    }
    expect(new Set(titles.values()).size, `titles: ${JSON.stringify(Object.fromEntries(titles))}`).toBe(1);
  });
});
