import { test, expect } from "./_cloudinary-stub";
import he from "../../messages/he.json";
import en from "../../messages/en.json";
import type { Page } from "@playwright/test";
import { ANSWERED_404_WAIT_MS, gotoAfterAnswered404 } from "./_answered-404";

// MEH-2422: an unknown URL is served by app/global-not-found.js (MEH-918, a
// real HTTP 404). It used to be a bare standalone document — no header, no
// footer, its own font and background, and an English line under the Hebrew.
// It must keep the 404 status AND look like the rest of the site: the site
// header and footer around the message, in the locale of the path.
// Two segments on purpose: a single unknown segment is a candidate producer
// slug (app/[locale]/[slug]) and needs the API to resolve to a 404.
// How each case opens its path, and the time that adds to the budget: a field
// per case, not a branch in the test (e2e-self-skip ratchet).
const plainGoto = (page: Page, path: string) => page.goto(path);
const direct = { open: plainGoto, extraMs: 0 };

const cases = [
  { path: "/no-such-section/meh-2422", copy: he.errors.not_found, lang: "he", other: en.errors.not_found, ...direct },
  { path: "/en/no-such-section/meh-2422", copy: en.errors.not_found, lang: "en", other: he.errors.not_found, ...direct },
  // MEH-3987: ONE segment under /en, a candidate business slug. The
  // middleware asks the API, gets a 404 and rewrites to the not-found page;
  // that rewrite used to drop next-intl's locale, so the page drew the Hebrew
  // sentence inside an <html> its own script had marked as English.
  // Its 404 status is minted only once the backend ANSWERS the lookup;
  // unanswered, the middleware fails open (200) by design — see
  // _answered-404.ts for the 15/12 staging measurement.
  {
    path: "/en/meh-3987-no-such-business",
    copy: en.errors.not_found,
    lang: "en",
    other: he.errors.not_found,
    open: gotoAfterAnswered404,
    extraMs: ANSWERED_404_WAIT_MS,
  },
];

for (const c of cases) {
  test(`404 ${c.path}: real 404 status, site chrome, ${c.lang} copy only`, async ({ page }) => {
    // The wait for the backend's answer comes on top of the usual budget.
    test.setTimeout(test.info().timeout + c.extraMs);
    const res = await c.open(page, c.path);
    expect(res?.status()).toBe(404);
    await expect(page.locator("#main-content h1")).toHaveText(c.copy.heading, { timeout: 15_000 });
    await expect(page.locator("html")).toHaveAttribute("lang", c.lang);
    // Site chrome: the shared header (its login link) and the shared footer.
    await expect(page.locator("header").first()).toBeVisible();
    await expect(page.getByTestId("footer-utility-links")).toHaveCount(1);
    // The other locale's sentence must not ride along.
    await expect(page.getByText(c.other.message)).toHaveCount(0);
    // One <main> landmark, and "home" stays in the path's locale.
    await expect(page.locator("main")).toHaveCount(1);
    await expect(page.getByRole("link", { name: c.copy.home })).toHaveAttribute("href", c.lang === "en" ? "/en" : "/");
  });
}
