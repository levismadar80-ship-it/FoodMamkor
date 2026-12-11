import { test, expect } from "./_cloudinary-stub";
import { expectSeen } from "./_seen";

test.describe("Homepage", () => {
  test("renders h1 and the header search", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 15_000 });
    // MEH-3080 (Sapir 11/12, Airbnb): the search is the header's, one visible
    // control per viewport (a labelled pill below md, a magnifier from md), and
    // the hero holds no field of its own. Visible ones only (MEH-3834: a hidden
    // server copy can sit in the streamed segment).
    const visibleSearch = page
      .locator('[data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(visibleSearch).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('[data-testid="hero-search"]').filter({ visible: true })).toHaveCount(0);
    // MEH-4131: present is not seen (MEH-4129). The heading, the search and the
    // first business card must be in view, opaque and on top.
    await expectSeen(page.locator("h1, h2").filter({ visible: true }).first(), "home heading");
    await expectSeen(visibleSearch, "header search");
    await expectSeen(page.getByTestId("producer-card").first(), "first business card", 20_000);
  });
});
