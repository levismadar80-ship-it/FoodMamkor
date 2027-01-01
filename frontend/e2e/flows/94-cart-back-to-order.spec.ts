import { test, expect, type Page } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NONE, NO_LOCAL_BACKEND } from "./_delivery-days-shared";

/**
 * Spec:     94-cart-back-to-order
 * Purpose:  «להמשך ההזמנה» on /cart, walked with real navigation (MEH-4821):
 *           the business page she came from is kept behind /cart (MEH-3987)
 *           with the quantity from before, and coming back to it has to read
 *           the cart again and open the order sheet on it. The unit test
 *           (OrderCartLink.test.jsx) calls `reload()` itself, so it cannot see
 *           a navigation that never triggers it. Also: the sheet opens once
 *           (not after Back, Forward or a reload), and a menu read that failed
 *           leaves the request for the next load.
 * Touches:  the PR run's own backend: /order-journey-demo, reads only. The
 *           cart is this browser's localStorage. The menu is read from the
 *           backend once per worker and replayed (see readMenuOnce).
 * Does NOT: send an order (57-order-journey does).
 */

/** backend/scripts/seed_order_journey_demo.py. By name: with no order set by the business, either product can come first on the page. */
const BREAD = "חלת דמו להזמנה";
const BREAD_PRICE = 25;

// The page kept behind the current one is still in the document, hidden.
const shown = (page: Page, testId: string) => page.getByTestId(testId).filter({ visible: true });

test.describe("from the cart back to the order (MEH-4821)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);

  test.beforeEach(async ({ page }) => {
    // A returning visitor: on desktop the cookie banner sits over the order bar.
    await page.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
    await readMenuOnce(page);
  });

  test("a quantity changed on /cart is what the order sheet opens on, once", async ({ page }) => {
    await addOneAndOpenCart(page);

    for (let i = 0; i < 3; i += 1) await shown(page, "order-plus").click();
    await expect(shown(page, "order-qty")).toHaveText("4");
    await expect(shown(page, "cart-total")).toContainText(String(4 * BREAD_PRICE));
    await shown(page, "cart-continue").click();

    const sheet = shown(page, "order-sheet");
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByTestId("order-qty")).toHaveText("4");
    await expect(sheet).toContainText(String(4 * BREAD_PRICE));
    await expect(page).toHaveURL(new RegExp(`/${NONE.slug}$`));

    await sheet.getByRole("button", { name: "סגירה", exact: true }).first().click();
    await expectClosedWithCart(page);

    await page.goBack();
    await expect(shown(page, "cart-continue")).toBeVisible({ timeout: 20_000 });
    await page.goForward();
    await expectClosedWithCart(page);

    await page.reload();
    await expectClosedWithCart(page);
  });

  test("the menu read fails once: the next load opens the sheet", async ({ page }) => {
    await addOneAndOpenCart(page);
    // Opened on its own, so the business page behind «להמשך ההזמנה» is a new one.
    await page.goto("/cart");
    await expect(shown(page, "cart-continue")).toBeVisible({ timeout: 20_000 });

    let failed = 0;
    await page.route("**/order-menu", async (route) => {
      failed += 1;
      await route.fulfill({ status: 503, contentType: "application/json", body: "{}" });
    });
    await shown(page, "cart-continue").click();
    await expect.poll(() => failed, { timeout: 20_000 }).toBeGreaterThan(0);
    await expect(shown(page, "order-sheet")).toHaveCount(0);
    await expect(page).toHaveURL(/\?order=open$/); // still asked for

    await page.unroute("**/order-menu");
    await page.reload();
    const sheet = shown(page, "order-sheet");
    await expect(sheet).toBeVisible({ timeout: 20_000 });
    await expect(sheet.getByTestId("order-qty")).toHaveText("1");
    await expect(page).toHaveURL(new RegExp(`/${NONE.slug}$`));
  });
});

const menuAnswers = new Map<string, { status: number; contentType: string; body: string }>();

/**
 * GET /producers/{id}/order-menu is limited to 60 a minute per IP
 * (product_order_offer.py), and each test here reads it about five times, so
 * ten repeats from one runner answered 429 and no sheet opened. The first good
 * answer is the backend's own and is replayed; a failed one is passed on and
 * not kept. A regex, so a test that unroutes its own glob leaves it.
 */
async function readMenuOnce(page: Page) {
  await page.route(/\/order-menu(\?|$)/, async (route) => {
    const key = new URL(route.request().url()).pathname;
    const kept = menuAnswers.get(key);
    if (kept) return route.fulfill(kept);
    const response = await route.fetch();
    const answer = {
      status: response.status(),
      contentType: response.headers()["content-type"] ?? "application/json",
      body: await response.text(),
    };
    if (response.ok()) menuAnswers.set(key, answer);
    return route.fulfill(answer);
  });
}

/** One loaf in the cart from the business page, then /cart through the header, as a buyer goes. */
async function addOneAndOpenCart(page: Page) {
  await page.goto(`/${NONE.slug}`);
  const add = shown(page, "order-add").and(page.getByRole("button", { name: BREAD })).first();
  await expect(add).toBeVisible({ timeout: 20_000 });
  await add.click();
  await expect(shown(page, "order-bar-open")).toBeVisible();
  await shown(page, "header-cart-link").click();
  await expect(shown(page, "cart-total")).toContainText(String(BREAD_PRICE), { timeout: 20_000 });
}

/** The bar shows the cart, so the menu was read and the sheet had its chance to open. */
async function expectClosedWithCart(page: Page) {
  await expect(shown(page, "order-bar-open")).toContainText(String(4 * BREAD_PRICE), { timeout: 20_000 });
  await expect(shown(page, "order-sheet")).toHaveCount(0);
}
