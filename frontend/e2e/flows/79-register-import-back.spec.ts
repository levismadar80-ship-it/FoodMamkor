import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { pickCity } from "./_pick-city";
import { checkSettled } from "./_check-settled";

/**
 * Module:   79-register-import-back
 * Purpose:  The phone's Back on business signup walks the import screens (the
 *           list of ways, website, preview) one at a time, and leaves a sent form with
 *           one press, to the page before it and no further.
 * Does NOT: read a real website or save a signup: the scan, the categories and
 *           the submit are route-mocked, so nothing is written.
 * Why here: two history stacks (?way= and ?step=) meet on this page. jsdom does
 *           not repeat what a browser does with two `history.go` calls: the
 *           vitest for the sent form stayed green while Chromium skipped /join
 *           (measured 22/12/2026 on a build without the fix).
 * Related:  lib/use-history-step.js · __tests__/UseHistoryStep.test.jsx ·
 *           flows/18-producer-register-wizard.spec.ts (Back between form steps).
 * History:  MEH-2857 (creation).
 */

test.use({ viewport: { width: 390, height: 844 } });

const SCAN = {
  ok: true, reason: null, url: "https://bakery.example.com", name: "מאפיית הדוגמה",
  phone: "0541234567", city: "חיפה", address: "הרצל 1", description: "לחם מחמצת",
  instagram: null, facebook: null, opening_hours: [],
  products: [{ name: "חלה", price: null, description: null, sizes: [], uncertain: [] }],
};

async function stub(page: Page) {
  const json = (body: unknown) => ({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/register/producer/import/scan", (route) => route.fulfill(json(SCAN)));
  await page.route("**/producer-identity-check", (route) => route.fulfill(json({ match: null })));
  await page.route("**/categories", (route) =>
    route.fulfill(json([
      { id: 1, name: "חלב וגבינות", slug: "dairy" },
      { id: 2, name: "לחמים ואפייה", slug: "bread" },
    ])),
  );
  await page.route("**/auth/register/producer", (route) =>
    route.request().method() === "POST" ? route.fulfill(json({ whatsapp_sent: true })) : route.fallback(),
  );
}

/** /join, then the four ways, the website, the preview and the filled form. */
async function importFromSite(page: Page) {
  await page.goto("/join");
  await page.goto("/register/producer?import=1");
  await page.getByTestId("import-way-link").click();
  await page.getByTestId("import-owner-confirm").check();
  await page.getByTestId("import-url").fill("bakery.example.com");
  await page.getByTestId("import-scan").click();
  await expect(page.getByTestId("import-preview")).toBeVisible();
  await page.getByTestId("import-continue").click();
  await expect(page.getByTestId("register-frame-account")).toBeVisible();
}

async function fillToCategory(page: Page) {
  await page.getByTestId("register-account-name").fill("טסט בדיקה");
  await page.getByTestId("register-account-email").fill("import-back@example.com");
  await page.getByTestId("register-account-password").fill("Abcdefgh1234");
  await page.getByTestId("register-account-next").click();
  await expect(page.getByTestId("register-details-name")).toHaveValue(SCAN.name);
  await pickCity(page.getByTestId("register-details-city"), "תל אביב");
  await checkSettled(page.getByTestId("register-fulfilment-onsite"));
  await page.getByTestId("register-details-next").click();
  await expect(page.getByTestId("register-frame-category")).toBeVisible();
}

test("Back walks the import screens one at a time, then leaves", async ({ page }) => {
  await stub(page);
  await importFromSite(page);
  await page.goBack();
  await expect(page.getByTestId("import-preview-name")).toContainText(SCAN.name);
  await page.goBack();
  await expect(page.getByTestId("import-link")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("import-opener")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/join$/);
});

test("a sent form is left with one Back, to the page before it", async ({ page }) => {
  await stub(page);
  await importFromSite(page);
  await fillToCategory(page);
  await page.getByTestId("category-chip-1").click();
  for (const cb of await page.getByTestId("register-frame-category").getByRole("checkbox").all()) await cb.check();
  await page.getByTestId("register-category-submit").click();
  await expect(page.getByTestId("register-frame-confirm")).toBeVisible();

  // evaluate, not goBack: the press lands inside the page first and the page
  // itself goes on from there.
  await page.evaluate(() => window.history.back());
  await expect(page).toHaveURL(/\/join$/);
  // and stays there: a second `history.go` would land a moment later.
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/join$/);
});

test("after a reload in the middle, one Back does not leave the page", async ({ page }) => {
  await stub(page);
  await importFromSite(page);
  await fillToCategory(page);
  await page.reload();
  // A reload in the middle of the form stays on the form (Sapir 31/12).
  await expect(page.getByTestId("register-frame-account")).toBeVisible();
  await expect(page).toHaveURL(/\/register\/producer\?import=1$/);
  // Five older entries: details, form, preview, website, and the page's first,
  // where the walk stops. Counted, because the first has the address we are on.
  await page.evaluate(() => {
    const w = window as unknown as { __pops: number };
    w.__pops = 0;
    window.addEventListener("popstate", () => { w.__pops += 1; });
    window.history.back();
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __pops: number }).__pops)).toBe(5);
  await expect(page.getByTestId("register-frame-account")).toBeVisible();
});
