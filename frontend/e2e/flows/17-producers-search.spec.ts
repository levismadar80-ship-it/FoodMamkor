import { test, expect } from "./_cloudinary-stub";

// The listing uses the same header search as the homepage. This suite
// checks the public route with no fixtures; no particular business is needed.
async function openSearch(page: import("@playwright/test").Page) {
  await page.locator(':is([data-testid="header-search"],[data-testid="header-search-mobile"]):visible').click();
  await expect(page.getByTestId("producers-search-form")).toHaveCount(0);
  return page.getByTestId("header-search-sheet");
}

test.describe("Producers search", () => {
  const TERM = "לחם";

  test("typing a term + Enter sets ?q= and shows the search chip", async ({ page }) => {
    await page.goto("/producers");
    const sheet = await openSearch(page);
    const input = sheet.getByRole("combobox");
    await expect(input).toBeFocused({ timeout: 15_000 });
    await input.fill(TERM);
    await sheet.getByTestId("hero-search-submit").click();
    await expect(sheet).toHaveCount(0);

    await page.waitForURL(/[?&]q=/, { timeout: 20_000 });
    expect(new URL(page.url()).searchParams.get("q")).toBe(TERM);

    // Active-filter strip renders a removable search chip (MagnifyingGlass icon
    // + the term; × span + icon are aria-hidden). Locate by data-testid and
    // assert it carries the term text.
    const chip = page.getByTestId("active-search-chip");
    await expect(chip).toBeVisible({ timeout: 10_000 });
    await expect(chip).toContainText(TERM);
  });

  test("clearing the term + submit drops ?q= and the search chip", async ({ page }) => {
    await page.goto(`/producers?q=${encodeURIComponent(TERM)}`);
    const sheet = await openSearch(page);
    const input = sheet.getByRole("combobox");
    await expect(input).toHaveValue(TERM);
    await input.fill("");
    await input.press("Enter");
    await expect(sheet).toHaveCount(0);
    await page.waitForURL((url) => !new URL(url).searchParams.has("q"), {
      timeout: 20_000,
    });
    await expect(page.getByTestId("active-search-chip")).toHaveCount(0);
    // Page resolves to the grid or a graceful empty state — never a crash.
    await expect(page.locator("main, [role='main']").first()).toBeVisible();
  });

  // MEH-819: /search is gone and the one results page is /producers. The
  // vitest guard reads the rule out of next.config.js; this one asks the
  // running server, so a rule that is present but shadowed or malformed still
  // goes red here. maxRedirects: 0 keeps the 308 itself observable.
  test("/search?q= answers 308 to /producers?q= (MEH-819)", async ({ request }) => {
    for (const [from, to] of [
      ["/search?q=bread", "/producers?q=bread"],
      ["/he/search?q=bread", "/he/producers?q=bread"],
      ["/en/search?q=bread", "/en/producers?q=bread"],
    ]) {
      const res = await request.get(from, { maxRedirects: 0 });
      expect(res.status(), `${from} must 308`).toBe(308);
      expect(new URL(res.headers().location, "http://x").pathname + new URL(res.headers().location, "http://x").search, `${from} → ${to}`).toBe(to);
    }
  });

  test("/producers?focus=1 autofocuses the search input on load", async ({ page }) => {
    await page.goto("/producers?focus=1");
    const input = page.getByTestId("header-search-sheet").getByRole("combobox");
    await expect(input).toBeVisible({ timeout: 15_000 });
    await expect(input).toBeFocused({ timeout: 10_000 });
  });
});
