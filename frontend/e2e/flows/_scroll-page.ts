import { expect, type Page } from "@playwright/test";

/**
 * Module:   _scroll-page
 * Purpose:  Scroll the page by `dy` on every engine a spec runs in. Chromium
 *           gets a real mouse wheel. WebKit gets `window.scrollBy`, one step a
 *           frame: Playwright's `mouse.wheel` throws there on a phone project
 *           («Mouse wheel is not supported in mobile WebKit»), and it has no
 *           way to swipe. The page's scroll listeners get real scroll events
 *           either way.
 * Does NOT: prove finger scrolling on an iPhone (momentum, rubber band); that
 *           is the iPhone simulator gate's job, as in `_real-touch.ts`. Nor
 *           scroll a panel or a sheet: only the page itself.
 * History:  MEH-4781 (creation; spec 75 was red on the nightly WebKit run).
 */
export async function scrollPage(page: Page, dy: number): Promise<void> {
  const before = await page.evaluate(() => window.scrollY);
  if (page.context().browser()?.browserType().name() === "webkit") {
    await page.evaluate(async (total) => {
      const STEPS = 10;
      for (let i = 0; i < STEPS; i += 1) {
        window.scrollBy({ top: total / STEPS, behavior: "instant" });
        await new Promise<void>((r) => requestAnimationFrame(() => r()));
      }
    }, dy);
  } else {
    // eslint-disable-next-line e2e-sticky/no-bare-wheel -- the one owner of the wheel; WebKit took the branch above
    await page.mouse.wheel(0, dy);
  }
  await expect
    .poll(async () => Math.sign((await page.evaluate(() => window.scrollY)) - before), { message: "control: the page scrolled" })
    .toBe(Math.sign(dy));
}
