import { test, expect, type Page } from "./_cloudinary-stub";
import { findTapSteals } from "./_tap-steal";
import { chromeBands, findCoveredControls } from "./_real-touch";
import { pickProducer, detailPath, REQUIREMENTS } from "./_producer-fixture";

/**
 * Spec:     71-big-text-and-landscape (MEH-4300 parts E and F)
 * Purpose:  Two phones every other spec ignores.
 *           E: 200% text at 390×844 (iPhone Dynamic Type, Android font scale).
 *              flows/44 already proves no control leaves the screen at 375;
 *              this adds what a finger feels: no control drawn over another,
 *              and no invisible margin stealing a tap (the part A sweep).
 *           F: the phone turned sideways, 844×390. The header, BottomNav and
 *              the sticky bars share 390 px of height with the content.
 * Pass:     no control covers another inside the content band; no tap steal;
 *           no horizontal page scroll; in landscape the fixed chrome leaves at
 *           least half the screen's height to the content.
 * Control:  the root font really is 32 px (E); the viewport really is
 *           landscape (F); the page has a business card or heading (a page
 *           that did not render cannot pass empty); the cover check runs a
 *           known-overlap self-test first (its null is not a pass by default).
 * Gate:     the `mobile` project (a touch phone), as flows/65; the page-end
 *           check also on `desktop` (the launcher finding, see that test).
 * History:  MEH-4300 (creation).
 */

/** Of a landscape phone's 390 px, the share the content keeps at least. */
const MIN_CONTENT_SHARE = 0.5;
/** Settle after the root font changes: the badge line fits in JS (flows/44). */
const SETTLE_MS = 1_000;

test.use({ loadGuard: "errors" }); // the root font changes after load by design (MEH-3809, as flows/44)

async function onlyMobile(info: { project: { name: string } }) {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
  test.skip(info.project.name !== "mobile", "a touch phone: the mobile project only");
}

async function open(page: Page, path: string) {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto(path);
  await expect(page.locator("main h1, [data-testid=producer-card]").filter({ visible: true }).first(), "the page did not render").toBeVisible({
    timeout: 20_000,
  });
}

async function noHorizontalScroll(page: Page, tag: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(over, `horizontal page scroll at ${tag} (px)`).toBeLessThanOrEqual(0);
}

async function paths(page: Page): Promise<string[]> {
  const producer = await pickProducer(page.request, REQUIREMENTS.contactable);
  return ["/", "/producers", detailPath(producer)];
}

test.describe("big text and landscape (MEH-4300 E, F)", () => {
  test("self-test: a button drawn over a button is found", async ({ page }, info) => {
    await onlyMobile(info);
    await page.setContent(`
      <div style="position:relative;height:400px;padding-top:150px">
        <button style="width:200px;height:44px">under</button>
        <button style="position:absolute;top:150px;left:0;width:200px;height:44px;background:#2e6853">over</button>
      </div>`);
    const band = await chromeBands(page);
    expect(await findCoveredControls(page, band)).toEqual(["button[over] covers button[under]"]);
  });

  test("E: 200% text at 390×844 — nothing covers a control, nothing steals a tap", async ({ page }, info) => {
    await onlyMobile(info);
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of await paths(page)) {
      await open(page, path);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await page.waitForTimeout(SETTLE_MS);
      const root = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
      expect(root, `control (${path}): the root font scaled`).toBe(32);
      await noHorizontalScroll(page, `${path}, 200% text`);
      const covered = await findCoveredControls(page, await chromeBands(page));
      expect(covered, `${path}, 200% text: a control drawn over another`).toEqual([]);
      const steals = await findTapSteals(page);
      expect(steals, `${path}, 200% text: ${JSON.stringify(steals)}`).toEqual([]);
    }
  });

  test("F: landscape 844×390 — the chrome leaves room, nothing covers a control", async ({ page }, info) => {
    await onlyMobile(info);
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 844, height: 390 });
    for (const path of await paths(page)) {
      await open(page, path);
      const vp = page.viewportSize()!;
      expect(vp.width > vp.height, "control: the viewport is landscape").toBe(true);
      await noHorizontalScroll(page, `${path}, landscape`);
      // Scrolled into the page, where the sticky bars and BottomNav show.
      await page.evaluate(() => window.scrollTo(0, 600));
      await page.waitForTimeout(400);
      const band = await chromeBands(page);
      expect(
        band.bottom - band.top,
        `${path}, landscape: content keeps ${band.bottom - band.top}px of ${band.vh} (chrome top ${band.top}, bottom from ${band.bottom})`,
      ).toBeGreaterThanOrEqual(band.vh * MIN_CONTENT_SHARE);
      const covered = await findCoveredControls(page, band);
      expect(covered, `${path}, landscape: a control drawn over another`).toEqual([]);
      const steals = await findTapSteals(page);
      expect(steals, `${path}, landscape: ${JSON.stringify(steals)}`).toEqual([]);
    }
  });

  // The finding of F (09/12): the chat launcher covered the footer's last row
  // at the end of every page from 768 up, not only sideways (MEH-4300 fix in
  // ChatWidget: it reserves its 72px there too). Held at desktop width here.
  test("desktop 1280×800: at the end of the page nothing covers a control", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "the desktop project");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const path of ["/", "/producers"]) {
      await open(page, path);
      await expect(page.getByTestId("chat-launcher"), "control: the launcher is on the page").toBeVisible({ timeout: 15_000 });
      const covered = await findCoveredControls(page, await chromeBands(page));
      expect(covered, `${path}, 1280: a control drawn over another`).toEqual([]);
    }
  });
});
