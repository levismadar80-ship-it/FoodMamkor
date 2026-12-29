import { test, expect } from "./_cloudinary-stub";
import { expectSeen } from "./_seen";

test.describe("Homepage", () => {
  test("renders h1 and one search entry", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 15_000 });
    // One visible entry at the top: the home search pill (phone or desktop,
    // Sapir 15/12 «כמו Airbnb»; the header keeps an invisible box on home) or a
    // header search. The editable search stays in the shared dialog.
    const visibleSearch = page
      .locator('[data-testid="home-search-entry"], [data-testid="home-search-entry-desktop"], [data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(visibleSearch).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator('[data-testid="hero-search"]').filter({ visible: true })).toHaveCount(0);
    // MEH-4131: present is not seen (MEH-4129). The heading, the search and the
    // first business card must be in view, opaque and on top.
    await expectSeen(page.locator("h1, h2").filter({ visible: true }).first(), "home heading");
    await expectSeen(visibleSearch, "search entry");
    await expectSeen(page.getByTestId("producer-card").first(), "first business card", 20_000);
  });

  // MEH-3080 (11/12, first screen): on a 390×844 phone the first screen used
  // to show no business at all (hero ~312px, then the categories, the trust
  // band and the filters). The hero is shorter now (ADR-046: title and one
  // value line), so the first card starts on the first screen. Measured at the size the research used, not at the mobile
  // project's own (Pixel 5, 393×727). Wednesday noon: no Friday strip and no
  // holiday above the list.
  test("on a 390×844 phone the first business card starts on the first screen", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project (phone vs desktop), which the product cannot move
    test.skip(!info.project.use.isMobile, "the phone's first screen is the mobile project's");
    await page.clock.setFixedTime(new Date("2026-07-15T09:00:00Z")); // Wed 12:00 IDT
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    const card = page.getByTestId("producer-card").first();
    await expect(card).toBeVisible({ timeout: 20_000 });
    const at = await card.evaluate((el) => ({
      top: el.getBoundingClientRect().top + window.scrollY,
      vh: window.innerHeight,
    }));
    expect(at.vh, "control: the viewport is the phone size under test").toBe(844);
    expect(at.top, "the first business card starts inside the first screen").toBeLessThan(at.vh);
    // The card's photo, not only its first pixel row: its top edge is inside
    // the 390×844 screen as the page first draws it (review of PR #6408).
    const photo = card.getByTestId("producer-card-media");
    await expect(photo).toHaveCount(1);
    const box = await photo.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    expect(box.height, "control: the photo frame has its size").toBeGreaterThan(0);
    expect(box.top, "the photo starts below the top of the screen").toBeGreaterThanOrEqual(0);
    expect(box.top, "the photo's top edge is inside the first screen").toBeLessThan(at.vh);
    // ADR-046 (mobile preview, 15/12): the hero is the title and one value
    // line; on the phone its entry row follows it, above the first card: one
    // bar with the place and the search side by side (MEH-3080). No trust line and no band in the grid.
    await expect(page.getByTestId("home-trust-band")).toHaveCount(0);
    await expect(page.getByTestId("trust-lead")).toHaveCount(0);
    const tops = await page.evaluate(() => {
      const y = (id: string) => {
        const el = document.querySelector(`[data-testid="${id}"]`);
        return el ? el.getBoundingClientRect().top + window.scrollY : NaN;
      };
      return { value: y("hero-value-line"), location: y("home-entry-location"), search: y("home-search-entry") };
    });
    expect(tops.location, "the place row comes after the hero's value line").toBeGreaterThan(tops.value);
    expect(tops.search, "place and search sit on one line").toBe(tops.location);
    expect(tops.search, "the entry row is above the first card").toBeLessThan(at.top);
  });
});
