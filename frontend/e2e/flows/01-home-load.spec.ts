import { test, expect } from "./_cloudinary-stub";
import { expectSeen } from "./_seen";

test.describe("Homepage", () => {
  test("renders h1 and the hero search; the header search takes over once it scrolls away", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 15_000 });
    // Sapir 13/12 (Fiverr): the big search is in the hero, and the header's
    // waits until the hero's scrolls up under the header. Visible ones only
    // (MEH-3834: a hidden server copy can sit in the streamed segment).
    const heroSearch = page.getByTestId("home-hero").getByTestId("hero-search").filter({ visible: true });
    const headerSearch = page
      .locator('[data-testid="header-search-mobile"], [data-testid="header-search"]')
      .filter({ visible: true });
    await expect(heroSearch).toHaveCount(1, { timeout: 15_000 });
    await expect(headerSearch).toHaveCount(0);
    // MEH-4131: present is not seen (MEH-4129). The heading, the search and the
    // first business card must be in view, opaque and on top.
    await expectSeen(page.locator("h1, h2").filter({ visible: true }).first(), "home heading");
    await expectSeen(heroSearch, "hero search");
    await expectSeen(page.getByTestId("producer-card").first(), "first business card", 20_000);
    // Scroll the hero search out of view: the header's appears.
    await page.getByTestId("producer-card").first().scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const hero = document.querySelector('[data-testid="home-hero"]');
      if (hero) window.scrollTo(0, hero.getBoundingClientRect().bottom + window.scrollY);
    });
    await expect(headerSearch).toHaveCount(1, { timeout: 15_000 });
    await expectSeen(headerSearch, "header search after scroll");
  });

  // MEH-3080 (11/12, first screen): on a 390×844 phone the first screen used
  // to show no business at all (hero ~312px, then the categories, the trust
  // band and the filters). The hero is shorter now and carries the one trust
  // line (ADR-046), so the first card starts on the first screen. Measured at the size the research used, not at the mobile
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
    const photo = card.locator('[class*="aspect-square"]').first();
    await expect(photo).toHaveCount(1);
    const box = await photo.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top + window.scrollY, height: r.height };
    });
    expect(box.height, "control: the photo frame has its size").toBeGreaterThan(0);
    expect(box.top, "the photo starts below the top of the screen").toBeGreaterThanOrEqual(0);
    expect(box.top, "the photo's top edge is inside the first screen").toBeLessThan(at.vh);
    // ADR-046 (Sapir 12/12): the one trust line is in the hero, under the
    // value line, and the location (since 13/12 the chip at the start of the
    // hero's search) comes after it; both above the first card, and the old
    // band in the grid is gone.
    await expect(page.getByTestId("home-trust-band")).toHaveCount(0);
    const tops = await page.evaluate(() => {
      const y = (id) => {
        const el = document.querySelector(`#main-content [data-testid="${id}"]`);
        return el ? el.getBoundingClientRect().top + window.scrollY : NaN;
      };
      return { value: y("hero-value-line"), trust: y("trust-lead"), location: y("home-location-chip") };
    });
    expect(tops.trust, "the trust line comes right after the value line").toBeGreaterThan(tops.value);
    expect(tops.location, "the location row comes after the hero's trust line").toBeGreaterThan(tops.trust);
    expect(tops.location, "the location row is above the first card").toBeLessThan(at.top);
  });
});
