import { test, expect, type Page } from "./_cloudinary-stub";
import { findTapSteals } from "./_tap-steal";
import { chromeBands, findCoveredControls } from "./_real-touch";
import { pickProducer, detailPath, REQUIREMENTS } from "./_producer-fixture";
import { assistantEntry } from "./_assistant";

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
 * Limit:    E sets the root font after load. Real Dynamic Type / font scale
 *           also moves rem-based media queries; at 390 px every one of them
 *           resolves to the phone layout either way, so this is the same page,
 *           but it is an emulation, not the OS setting.
 * History:  MEH-4300 (creation).
 */

/** Of a landscape phone's 390 px, the share the content keeps at least. */
const MIN_CONTENT_SHARE = 0.5;
/** Two reads this far apart must agree before the page is measured. */
const STABLE_MS = 250;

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

/** Until the page height and the chrome hold still across STABLE_MS (the JS badge fit, a header that hides on scroll). */
async function settled(page: Page) {
  let last = "";
  await expect
    .poll(
      async () => {
        const now = JSON.stringify([await page.evaluate(() => document.documentElement.scrollHeight), await chromeBands(page)]);
        const same = now === last;
        last = now;
        return same;
      },
      { intervals: [STABLE_MS], timeout: 10_000, message: "the page never held still" },
    )
    .toBe(true);
  return chromeBands(page);
}

async function noHorizontalScroll(page: Page, tag: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `horizontal page scroll at ${tag} (px)`).toBeLessThanOrEqual(0);
}

/** `DEMO_SLUG` in backend/scripts/seed_demo_business.py: three photos. The first
 *  contactable business usually has one, so the small photos over the big one
 *  were checked only when the feed's order happened to change (30/12). */
const SEVERAL_PHOTOS = "/ruach-hasadeh";

async function paths(page: Page): Promise<string[]> {
  const producer = await pickProducer(page.request, REQUIREMENTS.contactable);
  return [...new Set(["/", "/producers", detailPath(producer), SEVERAL_PHOTOS])];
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

  // A zero-height sticky band whose bar overflows it (the phone home header
  // was one until spec 74, MEH-3080) must count the bar, or every control the
  // bar passes over at the page end reads as covered by it.
  test("self-test: a zero-height sticky band is as tall as the bar it carries", async ({ page }, info) => {
    await onlyMobile(info);
    await page.setContent(`
      <meta name="viewport" content="width=device-width">
      <body style="margin:0">
      <header style="position:sticky;top:0;height:0;overflow:visible">
        <div style="position:relative;height:120px;width:100%;visibility:hidden"></div>
      </header>
      <div style="height:2000px"></div>`);
    expect((await chromeBands(page)).top).toBe(120);
  });

  // 13/12, staging 9fee771: on /ruach-hasadeh at 200% text the section nav's
  // last pill («ביקורות») was scrolled out of its row (overflow-x), so its
  // centre lay outside the row's box and the hit test found the card under
  // the row. A control clipped by its own scroller is not covered by another.
  test("self-test: a control scrolled out of its row is clipped, not covered", async ({ page }, info) => {
    await onlyMobile(info);
    await page.setContent(`
      <meta name="viewport" content="width=device-width">
      <body style="margin:0">
      <div style="position:relative;height:400px;padding-top:150px">
        <div style="display:flex;overflow-x:auto;width:200px">
          <a href="#a" style="flex:none;display:block;width:150px;height:44px">first</a>
          <a href="#b" style="flex:none;display:block;width:150px;height:44px">clipped</a>
        </div>
        <button style="position:absolute;top:150px;left:200px;width:150px;height:44px">under</button>
      </div>`);
    const band = await chromeBands(page);
    expect(await findCoveredControls(page, band)).toEqual([]);
  });

  // The skip above must not swallow a real cover: a control inside a
  // scroller, in view, with a button drawn over it, and a fixed button
  // inside a short clipping wrapper drawn over a link, are both still found.
  test("self-test: inside a scroller a control drawn over another is still found", async ({ page }, info) => {
    await onlyMobile(info);
    await page.setContent(`
      <meta name="viewport" content="width=device-width">
      <body style="margin:0">
      <div style="position:relative;height:400px;padding-top:150px">
        <div style="position:relative;display:flex;overflow-x:auto;width:300px">
          <a href="#a" style="flex:none;display:block;width:150px;height:44px">inrow</a>
          <button style="position:absolute;top:0;left:0;width:150px;height:44px">overrow</button>
        </div>
        <a href="#c" style="display:block;margin-top:60px;width:150px;height:44px">plain</a>
        <div style="overflow:hidden;height:0">
          <button style="position:fixed;top:254px;left:0;width:150px;height:44px">fixedover</button>
        </div>
      </div>`);
    const band = await chromeBands(page);
    const found = await findCoveredControls(page, band);
    expect(found).toContain("button[overrow] covers a[inrow]");
    expect(found.some((f) => f.startsWith("button[fixedover] covers a[plain]"))).toBe(true);
  });

  test("self-test: at the page end a floating button over a link, and a link under the bottom bar, are found", async ({ page }, info) => {
    await onlyMobile(info);
    // The meta viewport matters: without it a phone lays the page out 980 px wide.
    await page.setContent(`
      <meta name="viewport" content="width=device-width">
      <body style="margin:0">
      <div style="height:1500px"></div>
      <a href="#a" style="display:block;width:120px;height:40px">covered</a>
      <div style="height:20px"></div>
      <a href="#b" style="display:block;width:120px;height:40px">tucked</a>
      <button style="position:fixed;left:0;bottom:70px;width:120px;height:60px">fab</button>
      <nav style="position:fixed;left:0;right:0;bottom:0;height:70px;background:#fff"></nav>`);
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const band = await chromeBands(page);
    const found = await findCoveredControls(page, band);
    expect(found).toContain("a[tucked] under the bottom chrome (page end)");
    expect(found.some((f) => f.startsWith("button[fab] covers"))).toBe(true);
  });

  test("E: 200% text at 390×844 — nothing covers a control, nothing steals a tap", async ({ page }, info) => {
    await onlyMobile(info);
    test.setTimeout(300_000);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of await paths(page)) {
      await open(page, path);
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      const band = await settled(page);
      const root = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
      expect(root, `control (${path}): the root font scaled`).toBe(32);
      await noHorizontalScroll(page, `${path}, 200% text`);
      const covered = await findCoveredControls(page, band);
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
      const band = await settled(page);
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
  // at the end of every page from 768 up, not only sideways (MEH-4300 fix: the
  // site footer keeps a fixed 72px from md up, globals.css). Held at desktop width here.
  test("desktop 1280×800: at the end of the page nothing covers a control", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "the desktop project");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const path of ["/", "/producers"]) {
      await open(page, path);
      await expect(assistantEntry(page), "control: the top bar is drawn").toBeVisible({ timeout: 15_000 });
      const covered = await findCoveredControls(page, await chromeBands(page));
      expect(covered, `${path}, 1280: a control drawn over another`).toEqual([]);
    }
  });
});
