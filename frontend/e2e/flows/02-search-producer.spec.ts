import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

test.describe("Search", () => {
  test("submitting the header search navigates to /producers?q=", async ({ page }) => {
    await page.goto("/");
    // MEH-3080 (Sapir 11/12, Airbnb): search opens from the header into a
    // sheet portalled to <body>; the field inside is the one HeroSearch. The
    // header control must be hydrated before the tap, or it has no handler.
    const opener = page
      .locator('[data-testid="home-search-entry"], [data-testid="home-search-entry-desktop"], [data-testid="header-search-mobile"], [data-testid="header-search"]')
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

  test("mobile home search docks into the header on scroll without losing a draft", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- desktop retains the header search at the top
    test.skip(!info.project.use.isMobile, "mobile docking");
    await page.goto("/");
    const hero = page.getByTestId("home-search-entry");
    const sheet = page.getByTestId("header-search-sheet");
    await hydrated(hero, "mobile hero search");
    await expect(hero).toBeVisible();
    // One bar on home (Sapir 15/12): the header adds no search of its own.
    await expect(page.getByTestId("header-search-mobile")).toHaveCount(0);
    await hero.click();
    await sheet.getByTestId("hero-search").fill("לחם מחמצת");
    await sheet.getByTestId("header-search-sheet-close").click();
    await page.getByTestId("producer-card").nth(4).scrollIntoViewIfNeeded();
    await expect(hero).toBeInViewport();
    await hero.click();
    await expect(sheet.getByTestId("hero-search")).toHaveValue("לחם מחמצת");
    await expect(sheet.getByTestId("hero-search")).toBeFocused();
  });

  test("the header search opens the same sheet off the home page", async ({ page }) => {
    await page.goto("/about");
    const opener = page
      .locator('[data-testid="home-search-entry"], [data-testid="home-search-entry-desktop"], [data-testid="header-search-mobile"], [data-testid="header-search"]')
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
