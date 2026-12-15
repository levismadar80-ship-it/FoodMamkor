import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";

/**
 * Opening home from another page on a phone does not move the page (15/12,
 * found on PR #6604's preview).
 *
 * WHAT IT CATCHES. Home's phone header used to take no flow space
 * (globals.css [data-home-search-header] had height 0) while every other
 * page's header took 61px. #main-content therefore started at y0 on / and at
 * y61 everywhere else, and a client navigation moved it 61px in the frame the
 * route committed. When that frame lands more than 500 ms after the tap (a slow
 * network), Chrome counts the move as a layout shift: CLS 0.286 in spec 58's
 * group-buy Back test, and home's real-user p75 CLS is 0.35 (Sentry).
 *
 * HOW. (1) #main-content starts at the same y on every phone discovery page,
 * read after the page is quiet, and home's photo still starts at the top of
 * the screen (the hero is pulled up under the transparent header band). (2) /group-buys → / and / → /group-buys by a
 * tap, with the route's RSC payload held back 900 ms so the commit lands past
 * the 500 ms input window: every animation frame from the tap until the new
 * route shows has #main-content at the same y, and no layout shift outside the
 * input window names #main-content or anything in the bottom bar as a source
 * (its tab highlight slid by inset-inline-start, one small shift per frame).
 *
 * NOT COVERED: desktop (the header has the same height on every route there);
 * shifts inside the new page's own content (the load guard in _load-guard.ts
 * reads those); a visitor with a larger text size, whose header is taller
 * than the 61px first-paint value of --chrome-top until Header.jsx measures it.
 */

const PHONE = { width: 390, height: 760 };
const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"];

async function mainTop(page: Page) {
  return page.evaluate(() => Math.round(document.getElementById("main-content")!.getBoundingClientRect().top + scrollY));
}

async function heroTop(page: Page) {
  const hero = page.getByTestId("home-hero").filter({ visible: true });
  await expect(hero).toHaveCount(1);
  return hero.evaluate((el) => Math.round(el.getBoundingClientRect().top + scrollY));
}

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "phone header only; one project is enough");
  await page.setViewportSize(PHONE);
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

test("#main-content starts at the same y on home and on every discovery page", async ({ page }) => {
  const tops: Record<string, number> = {};
  for (const route of ROUTES) {
    await page.goto(route, { waitUntil: "load" });
    await expect(page.locator(`[data-discovery-chrome-route="${route}"]`)).toBeAttached();
    tops[route] = await mainTop(page);
    if (route === "/") expect(await heroTop(page), "home hero top after load").toBe(0);
  }
  // Every route against the first non-home one, so the failure names the page.
  for (const route of ROUTES) expect(tops[route], `#main-content top on ${route}`).toBe(tops["/producers"]);
  expect(tops["/producers"]).toBeGreaterThan(0);
});

for (const [from, to, link] of [
  ["/group-buys", "/", '[data-chrome-track] a[href="/"]'],
  ["/", "/group-buys", 'nav a[href="/group-buys"]'],
] as const) {
  test(`a slow ${from} → ${to} navigation does not move #main-content`, async ({ page }) => {
    await page.goto(from, { waitUntil: "load" });
    await expect(page.locator(`[data-discovery-chrome-route="${from}"]`)).toBeAttached();
    const target = page.locator(link).filter({ visible: true }).first();
    await expect(target).toBeVisible();
    // Hold the next route's server payload, as a slow phone network does.
    await page.route("**/*", async (route) => {
      if (route.request().headers()["rsc"] === "1") await new Promise((r) => setTimeout(r, 900));
      await route.fallback();
    });
    await page.evaluate(() => {
      const w = window as unknown as { __tops: number[]; __shifts: { t: number; recent: boolean; main: boolean; nav: boolean }[]; __t0: number };
      w.__tops = [];
      w.__shifts = [];
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { startTime: number; hadRecentInput: boolean; sources: { node?: Node }[] }[]) {
          w.__shifts.push({
            t: e.startTime - w.__t0,
            recent: e.hadRecentInput,
            main: e.sources.some((s) => (s.node as Element | undefined)?.id === "main-content"),
            nav: e.sources.some((s) => !!(s.node as Element | undefined)?.closest?.('[data-testid="bottom-nav"]')),
          });
        }
      }).observe({ type: "layout-shift" });
      addEventListener("click", () => {
        w.__t0 = performance.now();
        const tick = () => {
          w.__tops.push(Math.round(document.getElementById("main-content")!.getBoundingClientRect().top + scrollY));
          if (performance.now() - w.__t0 < 3000) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, { capture: true, once: true });
    });
    const before = await mainTop(page);
    await target.click();
    await expect(page.locator(`[data-discovery-chrome-route="${to}"]`)).toBeAttached({ timeout: 10_000 });
    await expect.poll(() => page.evaluate(() => (window as unknown as { __tops: number[] }).__tops.length), { timeout: 5_000 }).toBeGreaterThan(60);
    const { tops, shifts } = await page.evaluate(() => {
      const w = window as unknown as { __tops: number[]; __shifts: { t: number; recent: boolean; main: boolean; nav: boolean }[] };
      return { tops: w.__tops, shifts: w.__shifts };
    });
    if (to === "/") expect(await heroTop(page), "home hero top after a client navigation").toBe(0);
    expect(new Set(tops), `#main-content top in every frame (was ${before} before the tap)`).toEqual(new Set([before]));
    expect(shifts.filter((s) => !s.recent && s.main), "layout shifts that move #main-content").toEqual([]);
    // The bottom bar's tab highlight slides to the new tab: by transform, so
    // no frame of it is a layout shift (it was 13 small ones by inset).
    expect(shifts.filter((s) => !s.recent && s.nav), "layout shifts inside the bottom bar").toEqual([]);
    // ...and it still lands under the tab of the page now shown.
    const centre = (box: { x: number; width: number } | null) => box!.x + box!.width / 2;
    const tab = page.getByTestId("bottom-nav").locator('a[aria-current="page"]');
    const mark = page.getByTestId("bottom-nav").locator("[data-bottom-nav-indicator]");
    await expect.poll(async () => Math.abs(centre(await mark.boundingBox()) - centre(await tab.boundingBox())), {
      message: "bottom bar highlight centre vs the current tab's centre",
    }).toBeLessThan(2);
  });
}
