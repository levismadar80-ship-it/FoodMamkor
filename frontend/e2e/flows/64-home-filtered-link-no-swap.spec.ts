import { test, expect } from "./_cloudinary-stub";
import type { Page, Route } from "@playwright/test";
import { expectSeen } from "./_seen";
import { hydrated } from "./_hydrated";

/**
 * MEH-3887 — a home link that carries a filter (?city=) never paints the
 * default list and then swaps it.
 *
 * The home page is prerendered without the query, so its HTML holds every
 * business; the city's list is fetched after hydration. Before the fix the
 * grid went from 8 cards to the city's 2 when that fetch landed, and the
 * sections under it jumped up into view: CLS 0.39–0.42 when the reader was
 * already at the grid (27-delivery-day-discoverability:150, staging 474f77e),
 * 0.116 on every reload of a scrolled city link (local production build).
 * The test is the reader who scrolls to the grid before the list lands.
 *
 * The filtered request is HELD until the test lets it go, so the reader is at
 * the grid before the list lands on every run, not only on a slow CI box. The
 * request still goes to the real backend and its real answer is used: only
 * its timing is held (e2e/CLAUDE.md: a stub, not a mock).
 *
 * CLS is Chromium-only (WebKit has no `layout-shift` entries).
 */

const CITY = "חיפה";
/** Summed over the whole load, stricter than CLS's session window. */
const LIMIT = 0.02;
const FILTERED_FEED = /\/api\/producers\?[^#]*delivery_city=/;

/** Holds the first filtered feed request until `release()` is called. */
async function holdFilteredFeed(page: Page) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route(FILTERED_FEED, async (route: Route) => {
    held = true;
    await gate;
    await route.continue();
  });
  return { release, wasHeld: () => held };
}

async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __meh3887: { sum: number; observed: boolean } };
    w.__meh3887 = { sum: 0, observed: false };
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
        if (!e.hadRecentInput) w.__meh3887.sum += e.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    w.__meh3887.observed = true;
  });
}

const shiftSum = (page: Page) =>
  page.evaluate(() => (window as unknown as { __meh3887: { sum: number; observed: boolean } }).__meh3887);

/**
 * Scroll the way a reader does (wheel) until the businesses section is at the
 * top, after hydration: a programmatic scroll before it is undone by the app's
 * fresh-arrival scroll to the top. Returns the scroll offset reached.
 */
async function wheelToGrid(page: Page) {
  await hydrated(main(page).getByTestId("delivery-day-chip"), "delivery-day chip");
  const top = await page.evaluate(() => (document.getElementById("producers-grid")?.getBoundingClientRect().top ?? 0) + window.scrollY);
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, top);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(top / 2);
}

const main = (page: Page) => page.locator("#main-content");

test.describe("MEH-3887 a filtered home link does not swap its list", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ browserName }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the engine, which the product cannot move: WebKit reports no layout-shift entries
    test.skip(browserName !== "chromium", "layout-shift entries exist in Chromium only");
  });

  test("?city= at the grid before the list lands: a skeleton, then the city's list, nothing moves", async ({ page }) => {
    await watchShifts(page);
    const feed = await holdFilteredFeed(page);
    await page.goto(`/?city=${encodeURIComponent(CITY)}`);
    await wheelToGrid(page);

    // The request is out and held: the default list must not be on screen.
    await expect.poll(feed.wasHeld).toBe(true);
    await expect(main(page).getByTestId("home-filter-pending")).toBeVisible();
    await expect(main(page).getByTestId("home-producers-results")).toBeHidden();

    feed.release();
    const results = main(page).getByTestId("home-producers-results");
    await expectSeen(results.getByTestId("home-producers-grid").locator(":scope > *").first(), "first card of the city's list");
    await expect(main(page).getByTestId("home-filter-pending")).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute("data-home-filtered", /.*/);

    const s = await shiftSum(page);
    expect(s.observed, "the layout-shift observer must have run").toBe(true);
    expect(s.sum, `layout shift over the load: ${s.sum.toFixed(3)}`).toBeLessThanOrEqual(LIMIT);
  });

  // Control: the gate is for a filtered URL only. A plain home load paints its
  // list from the server HTML and never shows the skeleton slot.
  test("control: plain / shows the server's list at once, no skeleton slot", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveAttribute("data-home-filtered", /.*/);
    await expectSeen(main(page).getByTestId("home-producers-grid").locator(":scope > *").first(), "first card");
    await expect(main(page).getByTestId("home-filter-pending")).toHaveCount(0);
  });
});
