import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";

test.describe("Search", () => {
  test("submitting the hero search on home navigates to /producers?q=", async ({ page }) => {
    await page.goto("/");
    // Sapir 13/12 (Fiverr): home has the big search in the hero (HeroSearch,
    // as in production 1.5.46). It must be hydrated before typing.
    const hero = page.getByTestId("home-hero");
    const searchInput = hero.getByTestId("hero-search");
    await expect(searchInput).toBeVisible({ timeout: 15_000 });
    await hydrated(searchInput, "the hero search field");
    await searchInput.fill("חלב");
    // Click the submit directly: Enter would pick the first suggestion.
    const submit = hero.getByTestId("hero-search-submit");
    await expect(submit).toBeVisible({ timeout: 15_000 });
    await submit.click();

    await page.waitForURL(/\/producers\?q=/, { timeout: 20_000 });
    await page.waitForLoadState("domcontentloaded");
    // Either cards or empty state — page must render without crash
    await expect(page.locator("main, [role='main']").first()).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId("home-hero").getByTestId("hero-search")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("header-search-sheet")).toHaveCount(0);
  });

  test("on home, the header search opens the sheet once the hero search has scrolled away", async ({ page }) => {
    await page.goto("/");
    const opener = page
      .locator('[data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(page.getByTestId("home-hero").getByTestId("hero-search")).toBeVisible({ timeout: 15_000 });
    await expect(opener).toHaveCount(0);
    await page.evaluate(() => {
      const hero = document.querySelector('[data-testid="home-hero"]');
      if (hero) window.scrollTo(0, hero.getBoundingClientRect().bottom + window.scrollY);
    });
    await expect(opener).toBeInViewport({ timeout: 15_000 });
    await hydrated(opener, "the header search control");
    await opener.click();
    const sheet = page.getByTestId("header-search-sheet");
    await expect(sheet.getByTestId("hero-search")).toBeFocused({ timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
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
