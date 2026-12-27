import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { hydrated } from "./_hydrated";

/**
 * Whatever moves the page while the mouse wheel is still gliding wins.
 * Sapir, 26/12: a business tapped in «בתי עסק דומים» opened at the bottom.
 * Lenis (components/SmoothScrollProvider.jsx) carried on toward its own target
 * after the router had scrolled the new page to 0, and it swallowed «back to
 * top» and section tabs the same way. Needs a real wheel and a real browser
 * scroll, which is why these are not component tests.
 */
// eslint-disable-next-line playwright/no-skipped-test -- gated on the device kind, which the product cannot move: a wheel exists only with a mouse
test.skip(({ isMobile }) => isMobile, "a wheel exists only with a mouse");

/** /terms, scrolled down by the wheel, with the glide still running. */
async function glidingDown(page: Page) {
  // The suite runs with reduced motion, and then Lenis never starts.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1280, height: 665 });
  await page.goto("/terms");
  const logo = page.locator('header a[href="/"]').first();
  await hydrated(logo, "header logo");
  await expect(page.locator("html.lenis")).toBeAttached();
  await page.mouse.move(640, 400);
  await expect.poll(async () => {
    // eslint-disable-next-line e2e-sticky/no-bare-wheel -- this test is about the wheel itself (Lenis's glide) and is skipped where there is no mouse
    await page.mouse.wheel(0, 600);
    return page.evaluate(() => window.scrollY);
  }).toBeGreaterThan(1500);
  return logo;
}

/** Where the page stands once nothing scrolls it any more. */
async function restingY(page: Page) {
  let last = -1;
  await expect.poll(async () => {
    const y = await page.evaluate(() => window.scrollY);
    const still = y === last;
    last = y;
    return still;
  }, { intervals: [300] }).toBe(true);
  return last;
}

// The wheel turns until the address changes, so the glide is running at the
// navigation however slow the machine is. One late turn may move the new page
// by itself, hence «near the top»; the fault left it thousands of pixels down.
test("a link followed while the wheel glides opens at the top", async ({ page }) => {
  const logo = await glidingDown(page);
  await logo.click();
  await expect.poll(async () => {
    const path = new URL(page.url()).pathname;
    // eslint-disable-next-line e2e-sticky/no-bare-wheel -- this test is about the wheel itself (Lenis's glide) and is skipped where there is no mouse
    if (path !== "/") await page.mouse.wheel(0, 200);
    return path;
  }, { intervals: [50], timeout: 20_000 }).toBe("/");
  expect(await restingY(page)).toBeLessThan(400);
});

for (const behavior of ["instant", "smooth"] as const) {
  test(`a button that scrolls to the top (${behavior}) works while the wheel glides`, async ({ page }) => {
    await glidingDown(page);
    await page.evaluate((how) => {
      const button = document.createElement("button");
      button.textContent = "to-top";
      button.style.cssText = "position:fixed;inset:200px auto auto 200px;z-index:99999;width:200px;height:80px";
      button.onclick = () => window.scrollTo({ top: 0, behavior: how });
      document.body.append(button);
    }, behavior);
    // eslint-disable-next-line e2e-sticky/no-bare-wheel -- this test is about the wheel itself (Lenis's glide) and is skipped where there is no mouse
    await page.mouse.wheel(0, 600);
    await page.mouse.click(300, 240);
    expect(await restingY(page)).toBeLessThan(50);
  });
}
