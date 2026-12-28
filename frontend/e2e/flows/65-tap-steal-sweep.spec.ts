import { test, expect } from "./_cloudinary-stub";
import { findTapSteals } from "./_tap-steal";

/**
 * Spec:     tap-steal-sweep (MEH-4300 part A)
 * Purpose:  no control's invisible margin takes a tap meant for another
 *           control, on the pages with business cards.
 *
 *           Prod sweep 04/12 (iPhone 13, WebKit and Chromium): the badge pills
 *           (`.tap-area`, MEH-4162) and «+N» (44px reach, MEH-4300) took taps
 *           from the card's photo link on /he and /he/producers. Every other
 *           spec taps the middle of a control, so all were green. The heart's
 *           6px ring and the newsletter's inline arrow are allowed on purpose
 *           (see `_tap-steal.ts`).
 *
 *           The two self-tests run first and need no server: a known stealing
 *           control must be found, and a clean one must not. If the sweep were
 *           dead it would print «no findings» for the pages too, and that null
 *           would read as a pass (testing.md «A probe whose null output…»).
 *
 * Gate:     the `mobile` project (390-wide touch). A page with no card fails
 *           at the card wait, it does not pass empty.
 */

test.describe("tap-steal sweep (MEH-4300)", () => {
  test.beforeEach(({}, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- a phone-width sweep; gated on the project name, which the product cannot move
    test.skip(testInfo.project.name !== "mobile", "phone-width sweep: mobile project only");
  });

  test("self-test: a padded button over a link is found", async ({ page }) => {
    await page.setContent(`
      <div style="position:relative;width:300px;height:300px;margin-top:120px">
        <a href="#x" style="display:block;width:300px;height:300px;background:#ddd">photo</a>
        <button style="position:absolute;bottom:20px;left:20px;padding:20px;background:transparent;border:0">
          <span style="background:#2e6853;color:#fff">tag</span>
        </button>
      </div>`);
    const found = await findTapSteals(page);
    expect(found.map((f) => f.steals)).toContain("button[tag] over a[photo]");
  });

  test("self-test: a button that is only its drawn box steals nothing", async ({ page }) => {
    await page.setContent(`
      <div style="position:relative;width:300px;height:300px;margin-top:120px">
        <a href="#x" style="display:block;width:300px;height:300px;background:#ddd">photo</a>
        <button style="position:absolute;bottom:20px;left:20px;padding:0;background:#2e6853;border:0;color:#fff">tag</button>
      </div>`);
    expect(await findTapSteals(page)).toEqual([]);
  });

  test("self-test: a 24px chip around a 20px pill steals nothing (WCAG 2.5.8 minimum, MEH-813)", async ({ page }) => {
    await page.setContent(`
      <div style="position:relative;width:300px;height:300px;margin-top:120px">
        <a href="#x" style="display:block;width:300px;height:300px;background:#ddd">photo</a>
        <button style="position:absolute;bottom:20px;left:20px;height:24px;padding:2px 0;background:transparent;border:0;display:flex;align-items:center">
          <span style="display:block;height:20px;width:60px;background:#2e6853"></span>
        </button>
      </div>`);
    expect(await findTapSteals(page)).toEqual([]);
  });

  test("self-test: two rows that only share an edge at a fractional y steal nothing (spec 71, 10/12)", async ({ page }) => {
    // The business page's product rows: transparent full-width buttons, a 1px
    // bottom border, stacked with no gap, starting at a fractional y. At
    // Pixel 5's 2.75 device pixel ratio the hit test of the shared edge
    // returned the lower row at a point outside its box. The edge falls at
    // y = 226.64, just below the sampled row y = 226 (70 + 6k).
    await page.setContent(`
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <style>body{margin:0}</style>
      <div style="padding-top:129.640625px">
        <button style="display:flex;box-sizing:border-box;width:100%;height:97px;background:transparent;border:0;border-bottom:1px solid #ccc;align-items:center">one</button>
        <button style="display:flex;box-sizing:border-box;width:100%;height:97px;background:transparent;border:0;border-bottom:1px solid #ccc;align-items:center">two</button>
        <div style="height:600px"></div>
      </div>`);
    expect(await page.evaluate(() => devicePixelRatio), "control: a fractional device pixel ratio").toBe(2.75);
    expect(await findTapSteals(page)).toEqual([]);
  });

  test("self-test: a transparent button laid over half of another is found", async ({ page }) => {
    // The other side of the edge rule above: a real overlap, inside the upper
    // control's own box, is still a steal.
    await page.setContent(`
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <div style="position:relative;padding-top:131.640625px">
        <button style="display:flex;width:100%;min-height:96px;background:transparent;border:0;align-items:center">under</button>
        <button style="position:absolute;top:180px;left:0;width:100%;min-height:96px;background:transparent;border:0;align-items:center">over</button>
        <div style="height:600px"></div>
      </div>`);
    const found = await findTapSteals(page);
    expect(found.map((f) => f.steals)).toContain("button[over] over button[under]");
  });

  for (const path of ["/", "/producers"]) {
    test(`${path}: no control steals a tap from another`, async ({ page }) => {
      test.setTimeout(180_000);
      // The cookie banner is fixed over ~100px of every screen and would hide
      // what is under it from elementFromPoint (same seed as global-setup.ts).
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
      await page.goto(path);
      await expect(
        page.locator('[data-testid="producer-card"]').filter({ visible: true }).first(),
        "no business card on the page — the subject of this sweep is missing",
      ).toBeVisible({ timeout: 20_000 });
      const found = await findTapSteals(page);
      expect(found, JSON.stringify(found, null, 1)).toEqual([]);
    });
  }
});
