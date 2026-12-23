/**
 * Spec:     86-sheet-over-cookie-banner
 * Purpose:  With the cookie question still unanswered, every button of a sheet
 *           the visitor opened on a phone can be pressed. The banner used to
 *           cover «התנתקות» in the account sheet.
 * How:      Playwright's trial click: all the checks of a real click (is
 *           another element on top?), without the click itself.
 * Touches:  nothing. The account's reads are answered here; no logout is sent.
 * Does NOT: set cookieConsent, which most specs do and why this was not seen.
 * Related:  tailwind.config.js Z_INDEX · components/AccountSheet.jsx ·
 *           components/public/ProductSheet.jsx · components/CookieBanner.jsx
 * History:  MEH-4467 (creation).
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./_cloudinary-stub";
import { hydrated } from "./_hydrated";
import { REQUIREMENTS, pickProducer } from "./_producer-fixture";
import { signInAs } from "./_real-session";
import he from "../../messages/he.json";

test.beforeEach(({}, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project, which the product cannot move: on a desktop the banner is one row and no sheet is anchored to the bottom
  test.skip(testInfo.project.name !== "mobile", "the phone sheets");
});

async function everyControlCanBePressed(sheet: Locator) {
  const controls = sheet.locator("a:visible, button:visible");
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await controls.nth(i).click({ trial: true, timeout: 5_000 });
}

async function openAccountSheet(page: Page) {
  await page.goto("/about");
  await expect(page.getByTestId("cookie-banner")).toBeVisible();
  const account = page.getByTestId("bottom-nav").getByRole("button", { expanded: false }).last();
  await hydrated(account, "bottom nav account button");
  await expect(account).toBeInViewport();
  await account.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  return sheet;
}

test("account sheet, signed in: «התנתקות» and every other row", async ({ page }) => {
  await signInAs(page, "consumer");
  await page.route("**/auth/me", (route) =>
    route.fulfill({ json: { id: 42, email: "guest@example.com", name: "שקד", role: "consumer" } }),
  );
  // The account's own side reads: not the subject, and a run without demo accounts has no session for them.
  await page.route("**/users/me/favorites", (route) => route.fulfill({ json: [] }));
  await page.route("**/users/me/orders/any", (route) => route.fulfill({ json: { any: false } }));
  const sheet = await openAccountSheet(page);
  const logout = sheet.getByRole("button", { name: he.account.menu.logout });
  await expect(logout).toBeVisible();
  await everyControlCanBePressed(sheet);
});

test("account sheet, signed out: every row", async ({ page }) => {
  await everyControlCanBePressed(await openAccountSheet(page));
});

test("product sheet: every button", async ({ page, request }) => {
  const producer = await pickProducer(request, REQUIREMENTS.contactable);
  // One product added to the real answer, so the sheet does not hang on the seed.
  const product = { id: "e2e-cookie-sheet", name: "מוצר בדיקה", image_url: null, price_min: 10, price_max: null, description: "תיאור" };
  await page.route(new RegExp(`/api/producers/${producer.id}(\\?.*)?$`), async (route) => {
    const real = await route.fetch();
    const body = await real.json();
    await route.fulfill({ response: real, json: { ...body, products: [product, ...(body.products || [])] } });
  });
  // preview=1 makes the page read the business in the browser, where the answer above is served.
  await page.goto(`/producer/${producer.id}?preview=1&product=${product.id}`);
  await expect(page.getByTestId("cookie-banner")).toBeVisible();
  const sheet = page.getByTestId("product-sheet");
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await everyControlCanBePressed(sheet);
});
