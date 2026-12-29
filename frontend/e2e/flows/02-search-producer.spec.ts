import { test, expect } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { stableCatalog } from "./_stable-catalog";
import { readList } from "./_list-read";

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
    // Click the submit button itself: Enter has its own unit tests.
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

  // MEH-4467: the business page adds the assistant's button to the bar, and on
  // a tablet it lay on top of the search button. The account side of the bar
  // differs by sign-in, so both are measured.
  for (const signedIn of [false, true]) {
    test(`business page: no header control covers another, signed ${signedIn ? "in" : "out"}`, async ({ page }, info) => {
      // eslint-disable-next-line playwright/no-skipped-test -- it sets its own widths, so one project is enough
      test.skip(!!info.project.use.isMobile, "sets its own widths; the desktop project runs it");
      const res = await readList(page.request, "/api/producers");
      expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
      const slug = stableCatalog((await res.json()) as Array<{ slug?: string }>).find((p) => p.slug)?.slug;
      expect(slug, "the seeded backend must list a business with a slug").toBeTruthy();
      // eslint-disable-next-line playwright/no-conditional-in-test -- `signedIn` is this test's parameter, not page state
      if (signedIn) {
        await page.addInitScript(() => localStorage.setItem("token", "header-width-test"));
        await page.route("**/api/auth/me", (route) =>
          route.fulfill({ json: { id: "00000000-0000-4000-8000-0000000000aa", email: "reader@example.com", name: "רותי כהן", role: "user", email_verified: true } }),
        );
        // A signed-in visitor's hearts read what she saved (businesses, and the
        // page's events and recipes); the fake token would 401 there and end
        // the session (MEH-4707).
        await page.route("**/api/users/me/favorites", (route) => route.fulfill({ json: [] }));
        await page.route("**/api/users/me/saved/ids", (route) => route.fulfill({ json: [] }));
        // The account menu asks once whether there are orders to list (use-my-orders-nav-gate).
        await page.route("**/api/users/me/orders/any", (route) => route.fulfill({ json: { any: false } }));
        // Public reads on the business page (its reviews, its events, the menu
        // of one that takes orders) carry the token too; the fake one 401s there
        // and ends the session. Send them on without it, so they still answer
        // from the seeded backend.
        for (const url of ["**/api/producers/*/reviews**", "**/api/producers/*/order-menu**", "**/api/events**"]) {
          await page.route(url, (route) => {
            const headers = { ...route.request().headers() };
            delete headers.authorization;
            return route.continue({ headers });
          });
        }
      }
      await page.setViewportSize({ width: 768, height: 900 });
      await page.goto(`/${slug}`);
      const bar = page.locator("header nav").first();
      await expect(bar.getByTestId("header-business-assistant")).toBeVisible({ timeout: 15_000 });
      // eslint-disable-next-line playwright/no-conditional-in-test -- `signedIn` is this test's parameter, not page state
      const account = signedIn ? bar.locator('button[aria-haspopup="menu"]') : bar.getByRole("link", { name: "כניסה" });
      await expect(account).toBeVisible();
      for (const width of [768, 820, 900, 1024]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() => bar.evaluate((nav) => {
            const boxes = [...nav.querySelectorAll("a, button")]
              .filter((el) => el.checkVisibility({ visibilityProperty: true }))
              .map((el) => ({ name: el.getAttribute("aria-label") || el.textContent?.trim(), box: el.getBoundingClientRect() }));
            const covered = boxes.flatMap((a, i) => boxes.slice(i + 1)
              .filter((b) => a.box.left < b.box.right && b.box.left < a.box.right && a.box.top < b.box.bottom && b.box.top < a.box.bottom)
              .map((b) => `${a.name} / ${b.name}`));
            // The search gives way, but a visitor can still see and hit it.
            const search = nav.querySelector('[data-testid="header-search"]');
            const searchUsable = !!search?.checkVisibility({ visibilityProperty: true }) && search.getBoundingClientRect().width >= 200;
            return { measured: boxes.length >= 4, searchUsable, covered };
          }), { message: `header controls at ${width}px` })
          .toEqual({ measured: true, searchUsable: true, covered: [] });
      }
    });
  }
});
