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
const NEAR_FEED = /\/api\/producers\?[^#]*\blat=/;

/** Holds the first filtered feed request until `release()` is called. */
async function holdFilteredFeed(page: Page, feed = FILTERED_FEED) {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route(feed, async (route: Route) => {
    held = true;
    await gate;
    await route.continue();
  });
  return { release, wasHeld: () => held };
}

async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    type Src = { node?: Node | null; previousRect: DOMRectReadOnly; currentRect: DOMRectReadOnly };
    type Shift = PerformanceEntry & { value: number; hadRecentInput: boolean; sources?: Src[] };
    const w = window as unknown as { __meh3887: { sum: number; observed: boolean; shifts: string[] } };
    w.__meh3887 = { sum: 0, observed: false, shifts: [] };
    // Names what moved, so a red says which element to fix (12/12: the train-11
    // red read 0.041 on two attempts and nothing else).
    const name = (n?: Node | null) => {
      if (!n || !(n instanceof Element)) return n ? n.nodeName : "?";
      const tid = n.getAttribute("data-testid");
      const attrs = [...n.attributes].map((a) => a.name).filter((a) => a.startsWith("data-home")).join(",");
      return `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ""}${tid ? `[${tid}]` : ""}${attrs ? `{${attrs}}` : ""}.${String(n.className).slice(0, 60)}`;
    };
    const r = (x: DOMRectReadOnly) => `${Math.round(x.x)},${Math.round(x.y)} ${Math.round(x.width)}x${Math.round(x.height)}`;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Shift[]) {
        if (e.hadRecentInput) continue;
        w.__meh3887.sum += e.value;
        const html = document.documentElement;
        const flags = [...html.attributes].map((a) => a.name).filter((a) => a.startsWith("data-home")).join(",");
        w.__meh3887.shifts.push(
          `${e.value.toFixed(4)} @${Math.round(e.startTime)}ms y=${Math.round(scrollY)} [${flags}] ` +
            (e.sources || []).map((s) => `${name(s.node)} ${r(s.previousRect)} -> ${r(s.currentRect)}`).join(" | "),
        );
      }
    }).observe({ type: "layout-shift", buffered: true });
    w.__meh3887.observed = true;
  });
}

const shiftSum = (page: Page) =>
  page.evaluate(() => (window as unknown as { __meh3887: { sum: number; observed: boolean; shifts: string[] } }).__meh3887);

/**
 * Scroll the way a reader does (wheel) until the businesses section is at the
 * top, after hydration: a programmatic scroll before it is undone by the app's
 * fresh-arrival scroll to the top. Returns the scroll offset reached.
 */
async function wheelToGrid(page: Page) {
  // The hero search entry is on every phone home load (the day chip left the
  // page for the «סינון» sheet, 15/12); its React props mark hydration.
  await hydrated(page.getByTestId("home-search-entry"), "home search entry");
  const top = await page.evaluate(() => (document.getElementById("producers-grid")?.getBoundingClientRect().top ?? 0) + window.scrollY);
  await page.mouse.move(195, 400);
  // eslint-disable-next-line e2e-sticky/no-bare-wheel -- Chromium-only spec (layout-shift entries)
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
    await expect(main(page).getByTestId("home-filter-pending")).toBeHidden();
    await expect(page.locator("html")).not.toHaveAttribute("data-home-filtered", /.*/);

    const s = await shiftSum(page);
    expect(s.observed, "the layout-shift observer must have run").toBe(true);
    // The two parts of the 24/12 flake (0.028), each on its own: under the limit
    // alone, so the sum caught them only when both landed on one run.
    // 1. The category row rests at scroll 0. A snap that pulls it (padding with no
    //    scroll-padding) is read by Chrome as a 254px jump of the tiles whenever
    //    the page's HTML arrives in pieces.
    const row = await main(page).getByTestId("home-category-shelf").evaluate((el) => ({ scrolls: el.scrollWidth > el.clientWidth, at: el.scrollLeft }));
    expect(row, "the category row scrolls, and its snap does not pull it").toEqual({ scrolls: true, at: 0 });
    // 2. The skeleton and the category row above it keep their place when the city
    //    chip fills its reserved row and when the list lands.
    expect(s.shifts.filter((x) => /\[home-(filter-pending|category-grid)\]/.test(x)), "the skeleton or the category row moved").toEqual([]);
    expect(s.sum, `layout shift over the load: ${s.sum.toFixed(3)}\n${s.shifts.join("\n")}`).toBeLessThanOrEqual(LIMIT);
  });

  // The place she left home with is in storage, not in the URL: the default
  // cards painted, then the chip and counter rows pushed them down (CLS 0.107
  // and 0.119 in spec 49 on CI, 27/12).
  test("/ with a remembered «קרוב אליי»: a skeleton, then the near list, nothing moves", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("mehamakor_home_near_me", String(Date.now()));
      window.localStorage.setItem("user_location", JSON.stringify({ lat: 32.8, lng: 35 }));
    });
    await watchShifts(page);
    const feed = await holdFilteredFeed(page, NEAR_FEED);
    await page.goto("/");
    await expect.poll(feed.wasHeld).toBe(true);
    await expect(main(page).getByTestId("home-filter-pending")).toBeVisible();
    await expect(main(page).getByTestId("home-producers-results")).toBeHidden();

    feed.release();
    await expectSeen(main(page).getByTestId("home-producers-grid").locator(":scope > *").first(), "first card of the near list");
    await expect(page.locator("html")).not.toHaveAttribute("data-home-filtered", /.*/);
    const s = await shiftSum(page);
    expect(s.observed, "the layout-shift observer must have run").toBe(true);
    expect(s.sum, `layout shift over the load: ${s.sum.toFixed(3)}\n${s.shifts.join("\n")}`).toBeLessThanOrEqual(LIMIT);
  });

  // Control: the gate is for a filtered feed only. A plain home load paints its
  // list from the server HTML and never shows the skeleton slot.
  test("control: plain / shows the server's list at once, no skeleton slot", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).not.toHaveAttribute("data-home-filtered", /.*/);
    await expectSeen(main(page).getByTestId("home-producers-grid").locator(":scope > *").first(), "first card");
    await expect(main(page).getByTestId("home-filter-pending")).toBeHidden();
  });
});
