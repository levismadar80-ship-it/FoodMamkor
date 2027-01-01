import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { hydrated } from "./_hydrated";
import { EXAMPLE } from "../axe-routes";
import { buildHasFlagOn } from "./_owner-sweep";
import { scrollPage } from "./_scroll-page";

/**
 * A control that filters a list stays on screen while the list scrolls, at
 * every width (Sapir 26/12: «למה בגלילה במחשב הקטגוריות לא נצמדו?»).
 *
 * WHY A SPEC OF ITS OWN. 69-viewport-parity and 76-discovery-bar-parity compare
 * what a phone and a computer HAVE, both read with the page at its top. Each
 * page gated its sticky bar to some widths, so a computer had every control and
 * lost them on the first scroll, and both specs stayed green.
 *
 * WHAT IT CHECKS, on every discovery page at 390, 768, 1024 and 1280:
 *  1. The controls painted at the top of the page (city, «סינון», categories,
 *     group status) are painted and can be pressed after scrolling past them.
 *     A control moves between places (the photo tiles become chips, the city
 *     goes to the header), so each is a job with every place it may live in.
 *  2. The open «סינון» panel on a computer: title, buttons and header are on
 *     screen, and its choices scroll only when the panel has no more room.
 *
 * Industry: Baymard, applied filters and categories stay visible on desktop;
 * Airbnb and Wolt pin the category row at every width.
 * /rescue is off in some builds and has bags only some days, so its test brings
 * its own list. NOT COVERED: /map (its list scrolls beside fixed controls).
 */

const ROUTES = ["/", "/producers", "/events", "/experiences", "/group-buys"] as const;
/** What each page must offer, whatever its data. Named here, so a control that
 *  never arrives is red and not skipped. The row of kinds is on the page at
 *  every width (Sapir 26/12: «מוצמדים כמו בדף הבית»).
 *  /experiences offers «סינון» only once there are workshops to tell apart: it is
 *  held when it is there. */
const expected = (route: string): Job[] => {
  if (route === "/experiences") return ["city"];
  if (route === "/group-buys") return ["city", "status"];
  return ["city", "filter", "categories"];
};
const WIDTHS = [390, 768, 1024, 1280] as const;
/** How far the row of controls may reach past the tabs above it, in px. On a
 *  phone the chips run to the edge of the screen on purpose, so nothing is held. */
const MAX_OVERHANG = { 390: Infinity, 768: 1, 1024: 1, 1280: 1 } as const;

/** A job, and every control that does it. */
const JOBS = {
  city: ["header-discovery-location", "home-entry-location", "home-bar-location", "header-bar-location"],
  filter: ["header-discovery-filters", "home-hero-filter-button", "home-filters-button", "header-filters-button"],
  categories: ["home-category-grid", "home-category-row", "producers-category-row", "events-chips-category"],
  status: ["group-buys-desktop-status"],
} as const;
type Job = keyof typeof JOBS;

/** The jobs a pointer can reach now: painted, inside the window, not covered. */
async function reachable(page: Page): Promise<Job[]> {
  return page.evaluate((jobs) => {
    const hit = (el: Element) => {
      const targets = el.matches("a, button") ? [el] : [...el.querySelectorAll("a, button")];
      return targets.some((target) => {
        const box = target.getBoundingClientRect();
        if (!box.width || !box.height) return false;
        const over = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return over !== null && target.contains(over);
      });
    };
    return Object.entries(jobs)
      .filter(([, ids]) => ids.some((id) => [...document.querySelectorAll(`[data-testid="${id}"]`)].some(hit)))
      .map(([job]) => job);
  }, JOBS) as Promise<Job[]>;
}

/** How far down the lowest of the page's own controls ends. */
const controlsEnd = (page: Page) => page.evaluate((ids) => Math.max(0, ...ids.flatMap((id) =>
  [...document.querySelectorAll(`[data-testid="${id}"]`)].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.top < innerHeight).map((box) => box.bottom),
)), Object.values(JOBS).flat());

/** How far a control of the bar reaches past the hub tabs, in px; 0 on a page with no tabs. */
const overhang = (page: Page) => page.evaluate(() => {
  const tabs = [...document.querySelectorAll('[data-testid="listing-hub-tabs"] [role="tablist"]')].find((el) => el.checkVisibility())?.getBoundingClientRect();
  const slots = [...document.querySelectorAll("[data-discovery-bar] [data-discovery-slot]:not([data-top-bar])")].map((el) => el.getBoundingClientRect()).filter((box) => box.width && box.height);
  if (!tabs || !slots.length) return 0;
  return Math.round(Math.max(...slots.map((box) => Math.max(box.right - tabs.right, tabs.left - box.left))));
});

// The width is the variable here, so one project with a mouse sets all four.
// eslint-disable-next-line playwright/no-skipped-test -- gated on the project, which the product cannot move: every width is set by the tests themselves, so the phone project would repeat them
test.skip(({ isMobile }) => isMobile, "each test sets its own width");

for (const route of ROUTES) {
  for (const width of WIDTHS) {
    test(`${route} at ${width}: what filters the list stays on screen`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      // The status row is a choice only when a second status has groups (MEH-4821),
      // and the seed has open ones alone.
      await page.route("**/api/group-buys/counts**", (r) => r.fulfill({ json: { open: 1, funded: 1, fulfilled: 0 } }));
      await page.goto(route);
      const city = page.locator(JOBS.city.map((id) => `button[data-testid="${id}"]:visible, [data-testid="${id}"]:visible button`).join(", ")).first();
      await hydrated(city, `${route} city button`);
      // Before anything scrolls, every control this page must offer is there.
      let before: Job[] = [];
      await expect.poll(async () => {
        const now = await reachable(page);
        before = now;
        return expected(route).filter((job) => !now.includes(job));
      }, { message: `${route} at ${width}: missing at the top of the page`, timeout: 20_000 }).toEqual([]);
      // From a tablet up the row lines up with the tabs above it: once it drew
      // no box of its own on a phone, its width was lost on a computer too, and
      // the city button stood at the edge of the screen (26/12).
      expect(await overhang(page), `${route} at ${width}: the row of controls is wider than the tabs above it`).toBeLessThanOrEqual(MAX_OVERHANG[width]);

      const distance = Math.round(await controlsEnd(page)) + 250;
      await scrollPage(page, distance);
      // The phone rail of /producers leaves on the way down and returns on the
      // first pixels up (spec 75), so «on screen» is asked after a small step up.
      await scrollPage(page, -60);
      await expect.poll(() => page.evaluate(() => window.scrollY), { message: "control: scrolled past the controls" })
        .toBeGreaterThan(distance / 2);
      await expect.poll(async () => {
        const now = await reachable(page);
        return before.filter((job) => !now.includes(job));
      }, { message: `${route} at ${width}: gone after a scroll` }).toEqual([]);
    });
  }
}

for (const route of ["/", "/producers", "/events"] as const) {
  test(`${route}: the open filter panel keeps its title and buttons on a short computer screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 665 });
    await page.goto(route);
    const trigger = page.locator('[data-testid="home-filters-button"]:visible, [data-testid="header-filters-button"]:visible').first();
    await hydrated(trigger, `${route} «סינון»`);
    await expect(trigger).toBeInViewport();
    await trigger.click();
    const panel = page.locator("#filter-sheet-panel");
    await expect(panel.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
    await expect(panel.getByTestId("filter-sheet-apply-footer")).toBeInViewport({ ratio: 1 });
    // Its choices scroll only when the panel already reaches the end of its room.
    await expect.poll(() => panel.evaluate((el) => {
      const body = el.querySelector('[data-testid="filter-sheet-body"]')!;
      const banner = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--cookie-banner-h")) || 0;
      const roomLeft = window.innerHeight - banner - el.getBoundingClientRect().bottom;
      return body.scrollHeight <= body.clientHeight + 1 || roomLeft < 24;
    }), { message: "choices are cut while there is room under the panel" }).toBe(true);
  });
}

// The panel opens inside the header, a size container. An older Safari measures
// a fixed child from the container's box (WebKit bug 277122), so the area that
// closes the panel shrank to the bar and a click went through to a card.
for (const route of ["/producers", "/events"] as const) {
  test(`${route}: a click on the page closes the filter panel, also where the header holds fixed children`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(route);
    const trigger = page.locator('[data-testid="header-filters-button"]:visible');
    await hydrated(trigger, `${route} «סינון»`);
    await page.addStyleTag({ content: "header { contain: layout inline-size style !important; }" });
    await expect(trigger).toBeInViewport();
    await trigger.click();
    const panel = page.locator("#filter-sheet-panel");
    await expect(panel).toBeInViewport();
    const at = page.url();
    await page.mouse.click(30, 600);
    await expect(panel).toBeHidden();
    expect(page.url()).toBe(at);
  });
}

const HOUR = 3_600_000;
const bag = (n: number) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  date: new Date().toISOString().slice(0, 10), qty_left: 3, qty_total: 5,
  price_agorot: 3000, value_min_agorot: 7000, status: "active", state: "available",
  pickup_start: new Date(Date.now() + 2 * HOUR).toISOString(),
  pickup_end: new Date(Date.now() + 3 * HOUR).toISOString(),
  cancel_until: new Date(Date.now() + HOUR).toISOString(),
  producer: {
    id: "00000000-0000-4000-8000-0000000000a1", name: `מאפייה ${n}`, slug: "demo", city: "חיפה",
    location_city: "חיפה", location_address: "הרצל 3", reviews_count: 0, category_slug: KINDS[n % KINDS.length],
  },
});

const KINDS = ["bread", "dairy", "veg", "prepared"];

test.describe("the surprise bags", () => {
  // The server paints its own two bags, of one kind, and the test's 14 of four kinds replace them:
  // the row of kinds comes in over the list. With the server's own answer nothing moves.
  test.use({ loadGuard: "errors" });

  for (const width of WIDTHS) {
    test(`/rescue at ${width}: the city, the kinds of bag and «מיון» stay on screen, and the city is a button`, EXAMPLE, async ({ page, request }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the build's pilot flag, which this row cannot move; the nightly @example run has it on
      test.skip(!(await buildHasFlagOn(request, "/rescue")), "surprise bags are off in this build");
      await page.setViewportSize({ width, height: 700 });
      await page.route((u) => /\/api\/rescue\/offers\/?$/.test(u.pathname), (route) =>
        route.fulfill({ json: Array.from({ length: 14 }, (_, i) => bag(i + 1)) }));
      await page.goto("/rescue");
      await expect(page.getByTestId("rescue-bag-row")).toHaveCount(14);
      const bar = page.getByTestId("rescue-controls");
      // The city is in the header's bar. «מיון» is on the page from lg, and below it inside the bar's «סינון».
      // eslint-disable-next-line playwright/no-conditional-in-test -- the width is this test's parameter
      const city = width < 768 ? "header-discovery-location" : "header-bar-location";
      // eslint-disable-next-line playwright/no-conditional-in-test -- the width is this test's parameter
      const sort = width < 768 ? "header-discovery-filters" : width < 1024 ? "header-filters-button" : "rescue-list-sort";
      await hydrated(page.getByTestId(city).locator("visible=true").first(), "/rescue city button");
      // A field to type a city in, under the header's search, read as two searches.
      await expect(page.locator("main").locator("input:visible, [role=combobox]:not(select):visible")).toHaveCount(0);
      await scrollPage(page, 700);
      for (const id of [city, sort]) await expect(page.getByTestId(id).locator("visible=true").first()).toBeInViewport({ ratio: 1 });
      await expect(bar.getByTestId("rescue-types").getByRole("button").first()).toBeInViewport({ ratio: 1 });
    });
  }
});
