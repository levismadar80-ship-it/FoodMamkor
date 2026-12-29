/**
 * Spec:     98-owner-dashboard-in-english
 * Purpose:  Every owner-dashboard page on /en, on a phone: no town, region or
 *           event tag is left in Hebrew, and no heading, button, tab or label
 *           has its words cut or broken in the middle. English words are longer
 *           than Hebrew ones: «My workshops and experiences» stood beside its
 *           button as «worksh / ops» (26/12, MEH-4467).
 *           The row of tabs is also measured between a phone and a desktop.
 * How:      the page list of _owner-sweep.ts, the finder of 80-en-place-names
 *           and the finder of 78-cut-labels-phone, which read the public pages
 *           and the Hebrew dashboard.
 * Touches:  nothing, reads only.
 * Does NOT: open a card or a dialog; read what the owner typed (a pickup point
 *           is shown under the name it was given).
 * History:  MEH-4467 (creation).
 */
import { test, expect } from "./_cloudinary-stub";
import { CUT_ON_PURPOSE, cutLabels } from "./_cut-labels";
import { hebrewLeft, pickupLabels, shownTexts } from "./_en-place-names";
import { answerOrderSeen, barePath, FLAGGED, OWNER_FRAME, PAGES, settled, staysOpen, watchFailedReads } from "./_owner-sweep";
import { signInAs } from "./_real-session";

const OWNER = PAGES.filter((p) => staysOpen(p) && !FLAGGED[p]);

test.describe("the owner dashboard in English, on a phone (MEH-4467)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- the words are the same on a desktop; the narrow screen is the hard case
  test.skip(({ isMobile }) => !isMobile, "phone only");

  for (const path of OWNER) {
    test(`/en${path}`, async ({ page, baseURL }) => {
      if (!baseURL) throw new Error("playwright config must set baseURL");
      await signInAs(page, "producer");
      await answerOrderSeen(page);
      watchFailedReads(page, new URL(baseURL).origin);
      const answer = await page.goto(`/en${path}`);
      expect(answer?.status(), "control: the page answered").toBe(200);
      await settled(page);
      expect(barePath(page), "control: still on the page asked for").toBe(path.split("?")[0]);
      await expect(page.locator("html"), "control: in English").toHaveAttribute("lang", "en");
      await expect(page.locator(OWNER_FRAME).first(), "control: inside the owner dashboard").toBeAttached();

      const typed = pickupLabels(
        await page.evaluate(async () => {
          const res = await fetch("/api/producers/me", { headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
          return res.json();
        }),
      );
      const texts = (await shownTexts(page)).filter((text) => !typed.some((label) => text.includes(label)));
      expect.soft(hebrewLeft(texts), "towns, regions and tags in Hebrew").toEqual([]);

      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      const { measured, cut } = await page.evaluate(cutLabels, CUT_ON_PURPOSE.map((e) => e.selector));
      expect(measured, "control: labels to measure").toBeGreaterThan(3);
      expect.soft(cut, "words cut or broken").toEqual([]);
    });
  }

  // A phone held sideways and a small tablet: from 640 to 800 the row of tabs
  // was up to 147px wider than the page, on every screen of the dashboard.
  test("the row of tabs is never wider than the page, in both languages", async ({ page }) => {
    await signInAs(page, "producer");
    await answerOrderSeen(page);
    for (const lang of ["", "/en"]) {
      await page.goto(`${lang}/producer/dashboard/tools`);
      await settled(page);
      const row = page.locator("nav[data-top-bar] > div");
      await expect(row.locator("a"), "control: every tab and the shop link").toHaveCount(6);
      for (const width of [640, 667, 720, 768, 844, 1024]) {
        await page.setViewportSize({ width, height: 700 });
        await expect
          .poll(() => row.evaluate((el) => el.scrollWidth - el.clientWidth), { message: `${lang || "/he"} at ${width}` })
          .toBeLessThanOrEqual(0);
      }
    }
  });
});
