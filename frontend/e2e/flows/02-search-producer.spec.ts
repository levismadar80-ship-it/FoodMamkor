import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

test.describe("Search", () => {
  test("submitting the header search navigates to /producers?q=", async ({ page }) => {
    await page.goto("/");
    // MEH-3080 (Sapir 11/12, Airbnb): search opens from the header into a
    // sheet portalled to <body>; the field inside is the one HeroSearch. The
    // header control must be hydrated before the tap, or it has no handler.
    const opener = page
      .locator('[data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(opener).toBeInViewport({ timeout: 15_000 });
    await hydrated(opener, "the header search control");
    await opener.click();
    const sheet = page.getByTestId("header-search-sheet");
    const searchInput = sheet.getByTestId("hero-search");
    await expect(searchInput).toBeFocused({ timeout: 15_000 });

    await searchInput.fill("חלב");
    // Click the submit button directly — avoids the autocomplete dropdown
    // intercepting Enter (highlightIdx=0 on open, so Enter would navigate
    // to the first suggestion instead of /producers).
    // The sheet holds one HeroSearch, so its submit is unambiguous.
    const submit = sheet.getByTestId("hero-search-submit");
    await expect(submit).toBeVisible({ timeout: 15_000 });
    await submit.click();

    // Should land on /producers (with or without query string)
    await page.waitForURL(/\/producers/, { timeout: 20_000 });
    await page.waitForLoadState("domcontentloaded");

    // Either cards or empty state — page must render without crash
    await expect(page.locator("main, [role='main']").first()).toBeVisible();
    // The navigation closed the sheet, and Back does not reopen it.
    await expect(sheet).toHaveCount(0);
    await page.goBack();
    await expect(opener).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("header-search-sheet")).toHaveCount(0);
  });

  test("the header search opens the same sheet off the home page", async ({ page }) => {
    await page.goto("/about");
    const opener = page
      .locator('[data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(opener).toBeInViewport({ timeout: 15_000 });
    await hydrated(opener, "the header search control");
    await opener.click();
    const sheet = page.getByTestId("header-search-sheet");
    await expect(sheet.getByTestId("hero-search")).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
});
