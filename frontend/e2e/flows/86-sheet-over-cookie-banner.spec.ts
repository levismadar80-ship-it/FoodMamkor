/**
 * Spec:     86-sheet-over-cookie-banner
 * Purpose:  With the cookie question still unanswered, every button of a sheet
 *           the visitor opened on a phone can be pressed, and the bars fixed to
 *           the bottom edge are not under the banner. It used to cover
 *           «התנתקות» in the account sheet and the join button on /join.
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
import { scrollPage } from "./_scroll-page";
import he from "../../messages/he.json";

test.beforeEach(({}, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project, which the product cannot move: each test sets the width it needs, so a second project would repeat it
  test.skip(testInfo.project.name !== "mobile", "one project is enough");
});

async function expectEveryControlPressable(sheet: Locator) {
  const controls = sheet.locator("a:visible, button:visible");
  const count = await controls.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) await controls.nth(i).click({ trial: true, timeout: 5_000 });
}

/** Polled: the bar slides in, and the banner's height is published after it is drawn. */
async function expectAbove(item: Locator, banner: Locator) {
  await expect
    .poll(async () => {
      const [a, b] = [await item.boundingBox(), await banner.boundingBox()];
      return a && b ? Math.round(a.y + a.height - b.y) : NaN;
    })
    .toBeLessThanOrEqual(0);
}

async function openAccountSheet(page: Page, path = "/about") {
  await page.goto(path);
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
  await expectEveryControlPressable(sheet);
});

test("account sheet, signed out: every row", async ({ page }) => {
  await expectEveryControlPressable(await openAccountSheet(page));
});

// MEH-4821: the sheet stood 32px above the bar, and on /en it was mirrored.
for (const [path, dir] of [["/about", "rtl"], ["/en/about", "ltr"]]) {
  test(`account sheet on ${path}: 8px above the bar, in the page's direction`, async ({ page }) => {
    const sheet = await openAccountSheet(page, path);
    await expect(sheet).toHaveCSS("direction", dir);
    const bar = page.getByTestId("bottom-nav");
    // Polled: the sheet grows into place when it opens.
    await expect
      .poll(async () => {
        const [s, b] = [(await sheet.boundingBox())!, (await bar.boundingBox())!];
        return Math.round(b.y - (s.y + s.height));
      })
      .toBe(8);
  });
}

test("product sheet: the contact buttons", async ({ page, request }) => {
  const producer = await pickProducer(request, REQUIREMENTS.contactable);
  // One product added to the real answer, so the sheet does not hang on the seed.
  const product = { id: "e2e-cookie-sheet", name: "מוצר בדיקה", image_url: null, price_min: 10, price_max: null, description: "תיאור" };
  // A phone business with WhatsApp gives the sheet two buttons; one alone sits below the banner and proves nothing.
  const contact = { phone: "0501234567", primary_contact_method: "phone" };
  await page.route(new RegExp(`/api/producers/${producer.id}(\\?.*)?$`), async (route) => {
    const real = await route.fetch();
    const body = await real.json();
    await route.fulfill({ response: real, json: { ...body, ...contact, products: [product, ...(body.products || [])] } });
  });
  // preview=1 makes the page read the business in the browser, where the answer above is served.
  await page.goto(`/producer/${producer.id}?preview=1&product=${product.id}`);
  await expect(page.getByTestId("cookie-banner")).toBeVisible();
  const sheet = page.getByTestId("product-sheet");
  await expect(sheet).toBeVisible({ timeout: 20_000 });
  await expect(sheet.getByTestId("product-sheet-wa-secondary")).toBeVisible();
  await expect(sheet.getByTestId("product-sheet-cta")).toBeVisible();
  await expectEveryControlPressable(sheet);
});

// The bars fixed to the bottom edge stand on the banner instead of under it.
for (const width of [390, 800, 1280]) {
  test(`${width}px: the join bar and its button are clear of the banner`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/join");
    const banner = page.getByTestId("cookie-banner");
    await expect(banner).toBeVisible();
    const cta = page.getByTestId("join-sticky-cta");
    await expect(async () => {
      await scrollPage(page, 700);
      await expect(page.getByTestId("join-sticky-bar")).toHaveAttribute("data-visible", "true", { timeout: 500 });
    }).toPass({ timeout: 20_000 });
    await expect(cta).toBeInViewport();
    await cta.click({ trial: true, timeout: 5_000 });
    await expectAbove(page.getByTestId("join-sticky-bar"), banner);
  });
}

test("800px: a business page's contact bar and the home map button are clear of the banner", async ({ page, request }) => {
  await page.setViewportSize({ width: 800, height: 844 });
  const producer = await pickProducer(request, REQUIREMENTS.contactable);
  await page.goto(`/producer/${producer.id}`);
  const banner = page.getByTestId("cookie-banner");
  await expect(banner).toBeVisible();
  const cta = page.getByTestId("sticky-contact-bar").locator("a, button").last();
  await expect(async () => {
    await scrollPage(page, 900);
    await expect(cta).toBeInViewport({ timeout: 700 });
    await cta.click({ trial: true, timeout: 700 });
  }).toPass({ timeout: 20_000 });
  await expectAbove(cta, banner);

  await page.goto("/");
  await expect(banner).toBeVisible();
  await expectAbove(page.locator("[data-floating-map]"), banner);
});
