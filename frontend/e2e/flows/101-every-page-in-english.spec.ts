/**
 * Spec:     101-every-page-in-english
 * Purpose:  Every page of ../axe-routes.ts, as the role that uses it, on /en on
 *           a 375px phone: the page is in English, no button, tab, label or
 *           heading has its words cut, and it does not scroll sideways. English
 *           words are longer, so a row that fits in Hebrew can be cut here
 *           («4₪ per unit» on the price calculator, 29/12/2026).
 * How:      a page that is not held yet is a row of ../sweep-pages.ts
 *           (NOT_YET.english), which only shrinks.
 * Does NOT: look for Hebrew left on the page (80-en-place-names, and
 *           98-owner-dashboard-in-english), or open the admin: only the site's
 *           owner sees it, in Hebrew.
 * Related:  _page-looks.ts · 94-every-page-big-text.spec.ts (the Hebrew pages)
 * History:  MEH-4467 (creation).
 */
import { test, expect, type Page } from "./_cloudinary-stub";
import { pagesOf, type ScanEntry } from "../axe-routes";
import { opens } from "../sweep-pages";
import { GUEST_PAGES, SIGNED_IN_ROLES, keepRefreshedSession, notProvisioned, openWhole, resolvePath, sessionOf } from "./_every-page";
import { cutAt, sidewaysOverflow } from "./_page-looks";

const WIDTH = 375;

test.use({ viewport: { width: WIDTH, height: 812 } });

test.beforeEach(({ page: _page }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project, which the product cannot move
  test.skip(!info.project.use.isMobile, "a phone check; the width is set here, so desktop would repeat it");
});

async function expectEnglishFits(page: Page, entry: ScanEntry): Promise<void> {
  const target = `/en${await resolvePath(page, entry)}`;
  await openWhole(page, target, entry.lands);
  await expect(page.locator("html"), "control: the page is in English").toHaveAttribute("lang", "en");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const { measured, cut } = await cutAt(page, [WIDTH]);
  expect(measured, "control: the page has labels to measure").toBeGreaterThan(entry.noControls ? -1 : 3);
  expect.soft(cut, `words cut on ${target}`).toEqual([]);
  expect.soft(await sidewaysOverflow(page, "mobile"), `${target} scrolls sideways`).toEqual([]);
}

test("control: a cut label and a wide page are found", async ({ page }) => {
  await page.setContent(`<html lang="en"><meta name="viewport" content="width=device-width"><body style="margin:0">
    <button style="width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">planted cut button</button>
    <div style="width:600px;height:20px">planted wide row</div></body></html>`);
  expect((await cutAt(page, [WIDTH])).cut.join()).toContain("planted cut button");
  expect(await sidewaysOverflow(page, "mobile")).toHaveLength(1);
});

test.describe("every public page in English", () => {
  for (const entry of GUEST_PAGES.filter((e) => opens("english", "guest", e.route))) {
    test(`/en${entry.route}`, entry.details ?? {}, async ({ page }) => {
      await expectEnglishFits(page, entry);
    });
  }
});

for (const role of SIGNED_IN_ROLES.filter((r) => r !== "admin")) {
  test.describe(`every page in English, signed in as ${role}`, () => {
    const reason = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gates on the login fixture and its password, not on the product (specs 12 and 25)
    test.skip(reason !== null, reason ?? "");
    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

    for (const entry of pagesOf(role).filter((e) => opens("english", role, e.route))) {
      test(`/en${entry.route}`, entry.details ?? {}, async ({ page }) => {
        await expectEnglishFits(page, entry);
        expect(new URL(page.url()).pathname, "still signed in").not.toMatch(/\/login$/);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
