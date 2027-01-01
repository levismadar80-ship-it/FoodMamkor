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
 * the screen (the hero is pulled up under the transparent header band). (2) /group-buys → / and / → /map by a
 * tap, with the route's RSC payload held back 900 ms so the commit lands past
 * the 500 ms input window: every animation frame from the tap until the new
 * route shows has #main-content at the same y, and no layout shift outside the
 * input window names #main-content or anything in the bottom bar as a source
 * (its tab highlight slid by inset-inline-start, one small shift per frame).
 *
 * The bar's mark stands on the tapped tab during the hold, and the bar keeps its size when the page opens.
 * A finger that lands on the bar takes the mark with it, in Hebrew and in
 * English, and the tab it is lifted from opens.
 *
 * NOT COVERED: WebKit (layout-shift entries are Chromium-only); desktop (the
 * header has the same height on every route there);
 * shifts inside the new page's own content (the load guard in _load-guard.ts
 * reads those); a visitor with a larger text size, whose header is taller
 * than the 61px first-paint value of --chrome-top until Header.jsx measures it.
 */

const PHONE = { width: 390, height: 760 };
const ROUTES = ["/", "/producers", "/map", "/events", "/experiences", "/group-buys"];

async function mainTop(page: Page) {
  return page.evaluate(() => Math.round(document.getElementById("main-content")!.getBoundingClientRect().top + scrollY));
}

/** Where home's first block starts: the policy line while it shows, then the hero. */
async function heroTop(page: Page) {
  const hero = page.getByTestId("home-hero").filter({ visible: true });
  await expect(hero).toHaveCount(1);
  const notice = page.locator("[data-policy-notice]").filter({ visible: true });
  return notice.or(hero).first().evaluate((el) => Math.round(el.getBoundingClientRect().top + scrollY));
}

test.beforeEach(async ({ page }, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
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
    // eslint-disable-next-line playwright/no-conditional-expect, playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
    if (route === "/") expect(await heroTop(page), "home hero top after load").toBe(0);
  }
  // Every route against the first non-home one, so the failure names the page.
  for (const route of ROUTES) expect(tops[route], `#main-content top on ${route}`).toBe(tops["/producers"]);
  expect(tops["/producers"]).toBeGreaterThan(0);
});

// [locale prefix, from, to, link]. The /en case puts the bottom bar's
// highlight on a non-zero tab in LTR, where its direction sign is +1. «מפה» is
// the bar's second tab on every page and every day (MEH-4467).
for (const [prefix, from, to, link] of [
  ["", "/group-buys", "/", '[data-chrome-track] a[href="/"]'],
  ["", "/", "/map", '[data-testid="bottom-nav"] a[href="/map"]'],
  ["/en", "/", "/map", '[data-testid="bottom-nav"] a[href$="/map"]'],
] as const) {
  test(`a slow ${prefix}${from} → ${prefix}${to} navigation does not move #main-content`, async ({ page }) => {
    await page.goto(`${prefix}${from}`, { waitUntil: "load" });
    await expect(page.locator(`[data-discovery-chrome-route="${from}"]`)).toBeAttached();
    const target = page.locator(link).filter({ visible: true }).first();
    await expect(target).toBeVisible();
    // Hold the next route's server payload, as a slow phone network does.
    await page.route("**/*", async (route) => {
      if (route.request().headers()["rsc"] === "1") await new Promise((r) => setTimeout(r, 900));
      await route.fallback();
    });
    type Probe = { __bar: { ms: number; opened: boolean; mark: string | undefined; width: number }[]; __tops: number[]; __commitMs: number; __after: number; __shifts: { recent: boolean; main: boolean; nav: boolean }[] };
    await page.evaluate((to) => {
      const w = window as unknown as Probe;
      w.__tops = [];
      w.__bar = [];
      w.__shifts = [];
      w.__commitMs = -1;
      w.__after = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { hadRecentInput: boolean; sources: { node?: Node }[] }[]) {
          w.__shifts.push({
            recent: e.hadRecentInput,
            main: e.sources.some((s) => (s.node as Element | undefined)?.id === "main-content"),
            nav: e.sources.some((s) => !!(s.node as Element | undefined)?.closest?.('[data-testid="bottom-nav"]')),
          });
        }
      }).observe({ type: "layout-shift" });
      addEventListener("click", () => {
        const t0 = performance.now();
        // Every frame from the tap until 30 frames after the new route shows.
        const tick = () => {
          w.__tops.push(Math.round(document.getElementById("main-content")!.getBoundingClientRect().top + scrollY));
          if (w.__commitMs < 0 && document.querySelector(`[data-discovery-chrome-route="${to}"]`)) w.__commitMs = performance.now() - t0;
          w.__bar.push({
            ms: performance.now() - t0,
            opened: w.__commitMs >= 0,
            mark: document.querySelector<HTMLElement>("[data-bottom-nav-indicator]")?.dataset.selectedIndex,
            width: document.querySelector("[data-bottom-nav-pill]")!.getBoundingClientRect().width,
          });
          if (w.__commitMs >= 0) w.__after += 1;
          if (w.__after < 30) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, { capture: true, once: true });
    }, to);
    const before = await mainTop(page);
    await target.click();
    await expect(page.locator(`[data-discovery-chrome-route="${to}"]`)).toBeAttached({ timeout: 10_000 });
    expect(await mainTop(page), "#main-content top once the new route shows").toBe(before);
    await expect.poll(() => page.evaluate(() => (window as unknown as Probe).__after), { timeout: 5_000 }).toBeGreaterThanOrEqual(30);
    const { tops, bar, shifts, commitMs } = await page.evaluate(() => {
      const w = window as unknown as Probe;
      return { tops: w.__tops, bar: w.__bar, shifts: w.__shifts, commitMs: w.__commitMs };
    });
    // The hold must have pushed the commit past Chrome's 500 ms input window,
    // or every shift below would be "recent" and the shift checks pass on anything.
    expect(commitMs, "ms from the tap to the new route").toBeGreaterThan(500);
    // eslint-disable-next-line playwright/no-conditional-expect, playwright/no-conditional-in-test -- the branch is on this test's own route, width or project, never on what the page shows
    if (to === "/") expect(await heroTop(page), "home hero top after a client navigation").toBe(0);
    expect(new Set(tops), `#main-content top in every frame (was ${before} before the tap)`).toEqual(new Set([before]));
    expect(shifts.filter((s) => !s.recent && s.main), "layout shifts that move #main-content").toEqual([]);
    // The bottom bar's tab highlight slides by transform, so no frame of it is
    // a layout shift (by inset it was 11-13 small ones), and it lands under
    // the tab of the page now shown.
    expect(shifts.filter((s) => !s.recent && s.nav), "layout shifts inside the bottom bar").toEqual([]);
    // The mark answers the tap (Sapir 29/12): on the tapped tab while the page is
    // still held, never back on the old one, and the bar does not swell again
    // when the page opens. The first link is not in the bar: nothing to answer.
    // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own link
    if (link.includes("bottom-nav")) {
      const held = bar.filter((f) => f.ms > 200 && !f.opened);
      // eslint-disable-next-line playwright/no-conditional-expect -- as above
      expect(held.length, "frames while the page is held").toBeGreaterThan(5);
      // eslint-disable-next-line playwright/no-conditional-expect -- as above
      expect([...new Set(bar.filter((f) => f.ms > 200).map((f) => f.mark))], "marked tab from the tap on").toEqual(["1"]);
    }
    const widths = bar.filter((f) => f.opened).map((f) => f.width);
    expect(Math.max(...widths) - Math.min(...widths), "px the bar grows once the page opened").toBeLessThan(1);
    const centre = (box: { x: number; width: number } | null) => box!.x + box!.width / 2;
    const tab = page.getByTestId("bottom-nav").locator('a[aria-current="page"]');
    const mark = page.getByTestId("bottom-nav").locator("[data-bottom-nav-indicator]");
    await expect.poll(async () => Math.abs(centre(await mark.boundingBox()) - centre(await tab.boundingBox())), {
      message: "bottom bar highlight centre vs the current tab's centre",
    }).toBeLessThan(2);
  });
}

// Sapir 29/12: as Framework7's bar, whose mark runs out of the bar in Hebrew.
for (const prefix of ["", "/en"]) {
  test(`the mark follows a finger along the bar on ${prefix || "/"}`, async ({ page, context }) => {
    await page.goto(prefix || "/", { waitUntil: "load" });
    const nav = page.getByTestId("bottom-nav");
    const mark = nav.locator("[data-bottom-nav-indicator]");
    const middle = async (at: ReturnType<Page["locator"]>) => {
      const box = (await at.boundingBox())!;
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    // Laid out before React runs; the finger needs React, so wait for its answer.
    const from = await middle(nav.getByTestId("bottom-nav-tab-home"));
    const target = await middle(nav.getByTestId("bottom-nav-tab-map"));
    const cdp = await context.newCDPSession(page);
    const finger = (type: "touchStart" | "touchMove" | "touchEnd", x?: number, up = 0) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y: from.y - up }] });
    await expect(async () => {
      await finger("touchStart", from.x);
      try {
        await expect(nav.locator("[data-held]")).toBeAttached({ timeout: 500 });
      } catch (error) {
        await finger("touchEnd");
        throw error;
      }
    }).toPass({ timeout: 10_000 });
    for (const x of [(from.x + target.x) / 2, target.x]) {
      await finger("touchMove", x);
      // The bar itself grows by 3% under the finger, so a few px of play.
      await expect.poll(async () => Math.abs((await middle(mark)).x - x), { message: "px between the mark and the finger" }).toBeLessThan(5);
    }
    // Pulled off the bar, as a thumb that means to scroll: nothing opens.
    await finger("touchMove", target.x, 200);
    await expect(nav.locator("[data-held]")).toHaveCount(0);
    await finger("touchEnd");
    await expect.poll(async () => Math.abs((await middle(mark)).x - from.x), { message: "px between the mark and the open tab" }).toBeLessThan(2);
    await expect(page).toHaveURL(new RegExp(`${prefix}/?$`));
    // The same tab again, lifted on the bar.
    await finger("touchStart", from.x);
    await finger("touchMove", target.x);
    await finger("touchEnd");
    await expect(page).toHaveURL(new RegExp(`${prefix}/map$`));
    await expect(nav.locator("[data-held]")).toHaveCount(0);
  });
}
