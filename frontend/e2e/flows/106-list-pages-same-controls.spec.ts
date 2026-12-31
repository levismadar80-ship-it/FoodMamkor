/**
 * Spec:     106-list-pages-same-controls
 * Purpose:  Every page with a list has the same basic controls on a phone: the
 *           city, «סינון», «מיון» and the view button, each once. A page is
 *           without one only when lib/list-pages.js says why.
 * Why:      MEH-4821 (Sapir 31/12/2026: «שלא נפספס כל פעם משהו»). Each page
 *           looked right on its own; nobody saw that the category pages had no
 *           «סינון» and the home page no «מיון» until she opened them in turn.
 * Does NOT: press the controls (66, 76 and 101-list-view-switch do).
 * Add one:  a page needs a line in lib/list-pages.js and an address in
 *           ../axe-routes.ts; this file needs no change.
 */
import { test, expect } from "./_cloudinary-stub";
import { EXAMPLE_PAGES, OWN_TEST, SCANNED } from "../axe-routes";
import { LIST_CONTROLS, LIST_PAGES, hasControl, type ListControl } from "@/lib/list-pages";

test.use({ viewport: { width: 390, height: 844 } });

/** Where each control stands on a phone. */
const AT: Record<ListControl, string> = {
  city: ':is([data-testid="header-home-location"],[data-testid="header-discovery-location"],[data-testid="home-entry-location"]):visible',
  filters: ':is([data-testid="header-discovery-filters"],[data-testid="header-filters-button"],[data-testid="home-hero-filter-button"]):visible',
  sort: 'main select[data-testid*="sort"]:visible',
  view: 'main [data-testid="list-view-switch"]:visible',
};

/** Pages the seed has no address for: opened by no run, so said out loud here. */
const NOT_OPENED: Record<string, string> = {
  "producers/diet/[dietSlug]/page.js": "the seed has too few businesses of one diet; ListPages.test.js reads its source",
  "favorites/page.js": "without every control, and needs a signed-in visitor",
  "favorites/shared/[token]/page.js": "without every control, and needs a token",
};

const addresses = [...OWN_TEST.map((route) => ({ route, path: route })), ...SCANNED.guest, ...EXAMPLE_PAGES.guest];
const addressOf = (page: string) => {
  const route = `/${page.replace(/(^|\/)page\.jsx?$/, "").replace(/\([^)]+\)\//g, "")}`;
  const entry = addresses.find((one) => one.route === route);
  return entry && (entry.path ?? entry.route);
};

test.beforeEach(async ({ page }, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gates on the Playwright project, which the product cannot move
  test.skip(info.project.name === "desktop", "the phone's places are read here; 76 reads the desktop row");
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

for (const listPage of LIST_PAGES.filter(({ page }) => !(page in NOT_OPENED))) {
  test(`${listPage.page}: has the basic controls of a list, each once`, async ({ page }) => {
    const address = addressOf(listPage.page);
    expect(address, `an address for ${listPage.page} in e2e/axe-routes.ts`).toBeTruthy();
    await page.goto(address!);
    for (const control of LIST_CONTROLS) {
      const why = listPage.without?.[control];
      // A control that comes with the rows is read by its own page's test; here, never two.
      // eslint-disable-next-line playwright/no-conditional-in-test -- the branch is on this test's own table, never on what the page shows
      if (listPage.sometimes?.[control]) {
        await expect.soft(page.locator(AT[control]).nth(1), `${control}: there twice`).toBeHidden();
        continue;
      }
      await expect
        .soft(page.locator(AT[control]), why ? `no ${control}: ${why}` : `${control}: missing, or there twice`)
        .toHaveCount(hasControl(listPage, control) ? 1 : 0, { timeout: 20_000 });
    }
  });
}
