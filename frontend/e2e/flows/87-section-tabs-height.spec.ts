import { expect, test } from "./_cloudinary-stub";

/**
 * The height of the section tabs is known from the stylesheet.
 *
 * WHAT IT CATCHES. `--section-nav-h` in globals.css and the real bar drifting
 * apart (a taller pill, another line). The page would still work, because
 * SectionAnchorNav corrects the value on <html>, but that write restyles every
 * element, and on a business page it is part of the wait after the tap that
 * opened it (MEH-4467). Unit tests cannot see it: jsdom has no layout.
 *
 * NOT COVERED: larger text, where the correction is what should happen.
 */
test("the section tabs are as high as globals.css says, so nothing is written on <html>", async ({ page }) => {
  await page.goto("/join/orders");
  const nav = page.getByTestId("section-anchor-nav");
  await expect(nav).toBeVisible();
  // Set by the header after hydration: from here on the tabs have been measured too.
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--chrome-top"))).not.toBe("");
  const read = await nav.evaluate((el) => ({
    bar: `${Math.round(el.getBoundingClientRect().height)}px`,
    stylesheet: getComputedStyle(document.documentElement).getPropertyValue("--section-nav-h").trim(),
    written: document.documentElement.style.getPropertyValue("--section-nav-h"),
  }));
  expect(read).toEqual({ bar: read.bar, stylesheet: read.bar, written: "" });
});
