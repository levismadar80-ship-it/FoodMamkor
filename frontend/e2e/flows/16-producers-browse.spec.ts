import { test, expect } from "./_cloudinary-stub";

// Public browse journey: the /producers directory must render its <h1> and
// either a grid of producer cards or a graceful empty state — never a crash.
// Complements 02-search (search submit) and 03-detail (card → detail); this
// owns the directory *listing* surface and category-filtered navigation.
test.describe("Producers directory", () => {
  test("renders the directory heading and a card grid or empty state", async ({ page }) => {
    await page.goto("/producers");
    await page.waitForLoadState("domcontentloaded");

    await expect(page.locator("h1").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("main, [role='main']").first()).toBeVisible();

    // The page must resolve to one of the two valid states — cards OR a
    // non-empty main region (empty-state copy). Either way, no crash.
    const cards = page.locator('[data-testid="producer-card"]');
    await page
      .waitForFunction(
        () => document.querySelectorAll('[data-testid="producer-card"]').length > 0,
        { timeout: 10_000 },
      )
      .catch(() => {});
    const cardCount = await cards.count();
    if (cardCount > 0) {
      await expect(cards.first()).toBeVisible();
    } else {
      // Empty DB: the main region still renders meaningful content.
      const mainText = (await page.locator("main").first().innerText()).trim();
      expect(mainText.length).toBeGreaterThan(0);
    }
  });

  test("a category-filtered URL renders without crashing", async ({ page }) => {
    // Deep-link a category filter; the directory must render regardless of
    // whether the category yields results.
    await page.goto("/producers?category=bakery");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator("main, [role='main']").first()).toBeVisible();
  });
});

test("Hebrew mobile: no results explains the state and clears the search", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  // The empty answer is given here, not searched for: the real search also asks
  // Google what the words mean, so whether it finds something changes from day
  // to day (29/12: six businesses for random letters when the quota was used
  // up). That nothing is found for gibberish is pinned in
  // tests/test_meh4369_semantic_search.py. This test is about the screen.
  const query = "קךגחכךלחגכטצפזקסטגחצרכזפטקגצחסכרטזפק";
  const answered: (string | null)[] = [];
  await page.route(/\/producers\?/, (route) => {
    const asked = new URL(route.request().url()).searchParams;
    // Only the list: not the page itself, nor Next's own data for a page.
    if (route.request().resourceType() === "document" || asked.has("_rsc") || !asked.has("q")) return route.fallback();
    answered.push(asked.get("q"));
    return route.fulfill({ json: [], headers: { "x-total-count": "0", "access-control-expose-headers": "x-total-count" } });
  });
  await page.goto(`/producers?q=${encodeURIComponent(query)}`);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  const empty = page.getByTestId("producers-filter-empty");
  await expect(empty.getByRole("status").getByRole("heading")).toContainText(query);
  expect(answered, "the empty answer came from this test").toContain(query);
  const recover = empty.getByRole("button", { name: "כל בתי העסק" });
  await expect(recover).toBeEnabled();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await recover.focus();
  await expect(recover).toBeFocused();
  await recover.press("Enter");
  await expect.poll(() => new URL(page.url()).searchParams.has("q")).toBe(false);
  await expect(empty).toHaveCount(0);
});

test("Hebrew mobile: heart ink stays visible and logistics do not float", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/producers");
  const grid = page.getByTestId("producers-grid");
  const card = grid.getByTestId("producer-card").first();
  await expect(card).toBeVisible();
  const heart = card.getByTestId("card-heart");
  await expect(heart).toBeVisible();
  const width = await heart.evaluate((button) => button.getBoundingClientRect().width);
  expect(width).toBeGreaterThanOrEqual(44);
  const photoHeart = grid.locator('[data-card-action-surface][data-card-photo] [data-testid="card-heart"]').first();
  // The demo seed gives most businesses a photo (backend/scripts/seed_demo_producers.py),
  // so a photo card is always in the grid: a missing one is a failure, not a skip.
  await expect(photoHeart).toBeVisible();
  const ink = photoHeart.getByTestId("card-heart-glyph").locator("[data-ink]");
  await expect(ink).toHaveCSS("stroke", "rgb(255, 255, 255)");
  await expect(photoHeart.getByTestId("card-heart-glyph").locator("path")).toHaveCount(1);
  const gap = await card.getByTestId("card-logistics").evaluate((box) => ({
    clearance: box.getBoundingClientRect().top - box.previousElementSibling!.getBoundingClientRect().bottom,
    divider: getComputedStyle(box).borderTopWidth,
  }));
  expect(gap.clearance).toBeLessThanOrEqual(10);
  // One thin line above the logistics: the short card Sapir picked 26/12, in
  // place of the 15/12 card with no line (docs/DESIGN.md «Fact lines»; the
  // same 1px is pinned on the home grid, manual/home-03).
  expect(gap.divider).toBe("1px");
});
