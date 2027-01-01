import fs from "node:fs";
import { request, type Browser, type BrowserContext } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";
import { expectSeen } from "./_seen";
import { pickDay, israelDayPlus } from "./_delivery-days-shared";
import { orderCardOf, waitingCardOf } from "./_manual-order";
import { ensureFreshFixture, fixtureExists, fixturePath } from "../auth-fixture";
import { loginFailureMessage, withRateLimitRetry } from "../login-retry";

/**
 * Spec:     57-order-journey
 * Purpose:  The buyer's whole order journey on the site, against a real
 *           backend, no stubs: pick on the business page → the order sheet →
 *           the WhatsApp code → «שליחת הבקשה» → the status page says
 *           «pending» → the owner confirms in «הזמנות» → the buyer's page says
 *           «confirmed» → she cancels. A second test does the same as a
 *           signed-in buyer and reaches the order from «ההזמנות שלי».
 *           Every step was covered by unit tests alone (buyer journey research
 *           30/11/2026, gap 1); a break between two of them reached nobody.
 * Touches:  the PR run's own backend: business /order-journey-demo and its
 *           owner (backend/scripts/seed_order_journey_demo.py), the OTP test
 *           numbers and the ordering flag (scripts/e2e/start-local-backend.sh).
 * Does NOT: run against staging or a preview. No business there takes orders,
 *           and an order sent there would sit in a real owner's list; so the
 *           seed refuses any non-local DB and this spec runs only when the run
 *           names a local backend (E2E_API_URL, set by e2e.yml for PR runs).
 *           Runs on a phone only (`mobile`, and Safari's engine in the
 *           nightly job, e2e.yml every-form): the code
 *           route allows 5 sends an hour per IP, and the phone is where
 *           buyers order. Businesses that "any business" specs pick skip this
 *           one (flows/_stable-catalog.ts SPEC_ONLY_SLUGS).
 * History:  MEH-4084 (creation). MEH-4108: a reload keeps the cart, and
 *           sending the order empties it (the saved cart, MEH-4069).
 */

const API = process.env.E2E_API_URL || "";
const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
const SLUG = "order-journey-demo";
const OWNER_EMAIL = "order-owner@example.com";
// Exact strings on the backend's OTP_TEST_NUMBERS allow-list; one per test,
// so neither spends the other's three codes an hour per phone.
const GUEST_PHONE = "0500000091";
const SIGNED_IN_PHONE = "0500000092";
const TEST_CODE = "246810";

test.describe("order journey (MEH-4084)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page: only a PR run's local backend carries the order-taking business
  test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL); staging has no business that takes orders");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (the device), not the page: the code route's 5/hour per IP
  test.skip(({ isMobile }) => !isMobile, "the phone projects only (code sends per hour)");
  test.describe.configure({ timeout: 120_000 });

  test("a guest orders, the owner confirms, the buyer cancels", async ({ page, browser }) => {
    const buyerName = `אורחת ${Date.now()}`;
    const orderUrl = await sendOrder(page, { name: buyerName, phone: GUEST_PHONE });

    await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "pending");

    const owner = await ownerContext(browser, page);
    try {
      const board = await owner.newPage();
      await board.goto("/producer/dashboard/orders?tab=orders");
      const waiting = await waitingCardOf(board, buyerName);
      await waiting.getByTestId("order-action-confirm").click();
      // Confirmed, it leaves «מחכות לטיפול» for «מאושרות».
      await expect(waiting).toHaveCount(0);
      await board.getByTestId("orders-tab-confirmed").click();
      const card = orderCardOf(board, buyerName);
      await expect(card).toHaveAttribute("data-status", "confirmed");
    } finally {
      await owner.close();
    }

    // The buyer opens the link she kept (the token is in the hash). Her tab
    // is still on that URL, where a goto would only move the hash: reload.
    expect(page.url()).toContain(orderUrl);
    await page.reload();
    await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "confirmed");
    await cancel(page);
  });

  test("a signed-in buyer finds the order in «ההזמנות שלי» and cancels it", async ({ browser }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on a file global-setup writes from env, not on the page
    test.skip(!fixtureExists("consumer"), "global-setup provisioned no consumer (DEMO_CONSUMER_PASSWORD unset)");
    await ensureFreshFixture("consumer"); // minted once in global-setup, 15-minute TTL
    const context = await browser.newContext({ storageState: fixturePath("consumer"), ...mobileOf(test.info()) });
    try {
      const page = await context.newPage();
      // A retry starts from an account with no phone, as the first try did.
      await clearAccountPhone(page);
      const buyerName = `מחוברת ${Date.now()}`;
      const orderUrl = await sendOrder(page, { name: buyerName, phone: SIGNED_IN_PHONE });
      const orderId = new URL(orderUrl, "http://x").pathname.split("/").pop();

      await page.goto("/my-orders");
      const row = page.locator(`[data-testid="my-orders-row"][href*="${orderId}"]`);
      await expect(row).toBeVisible({ timeout: 20_000 });
      await row.click();
      await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "pending");
      await cancel(page);

      // The code proved her phone, so her account kept it: the next sheet
      // fills it in and asks no code (Sapir 09/12, «למה לא נשמר המספר»).
      await page.goto(`/${SLUG}`);
      await page.getByTestId("order-add").first().click();
      await expect(page.getByTestId("order-bar-open")).toBeInViewport();
      await page.getByTestId("order-bar-open").click();
      const sheet = page.getByTestId("order-sheet");
      await expect(sheet.getByTestId("order-sheet-phone")).toHaveValue(SIGNED_IN_PHONE);
      await expect(sheet.getByTestId("order-sheet-send-code")).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test.describe("with enlarged text", () => {
    // Doubling the text after load moves the page on purpose (as in 44 and 45); page errors still fail.
    test.use({ loadGuard: "errors" });

    // MEH-4467: at 200% text the amount control stood outside the window, so a
    // customer could not change how many she orders.
    test("at 200% text the amount control stays inside the order window", async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
      await page.goto(`/${SLUG}`);
      await page.getByTestId("order-add").first().click();
      await expect(page.getByTestId("order-bar-open")).toBeInViewport();
      await page.getByTestId("order-bar-open").click();
      const sheet = page.getByTestId("order-sheet");
      const stepper = sheet.getByTestId("order-stepper").first();
      await expect(stepper).toBeVisible();
      await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
      await expect(sheet.getByTestId("order-plus").first(), "control: the text really doubled").toHaveCSS("height", "88px");
      const [box, frame] = [await stepper.boundingBox(), await sheet.boundingBox()];
      expect(box!.x).toBeGreaterThanOrEqual(frame!.x);
      expect(box!.x + box!.width).toBeLessThanOrEqual(frame!.x + frame!.width);
      await sheet.getByTestId("order-plus").first().click();
      await expect(sheet.getByTestId("order-qty").first()).toHaveText("2");
    });
  });

  test("on a phone turned sideways the send row does not cover the form", async ({ page }) => {
    // 844 × 390: an iPhone 13 held sideways (Sapir's second screenshot, 09/12).
    await page.setViewportSize({ width: 844, height: 390 });
    // A first visit's cookie bar sits on the order bar at this width (md:
    // bottom-0) and takes the click. Answered, as in the signed-in tests'
    // storageState, so the test measures the sheet and not the consent bar.
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
    await page.goto(`/${SLUG}`);
    await page.getByTestId("order-add").first().click();
    await expect(page.getByTestId("order-bar-open")).toBeInViewport();
    await page.getByTestId("order-bar-open").click();
    const footer = page.getByTestId("order-sheet-footer");
    await expect(footer).toBeVisible();
    // Static, not sticky: the row is the last part of the form, after the
    // name and the phone, instead of a band over half the sheet.
    await expect(footer).toHaveCSS("position", "static");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(footer).toHaveCSS("position", "sticky");
    // MEH-4600: the times sit in equal columns (Sapir 15/12, «השעות לא
    // מסודרות»): every time button is as wide as the others, so the rows line up.
    const times = page.getByTestId("order-sheet-slot").getByRole("radio");
    await expect(times.first()).toBeVisible();
    await pickDayWithTwoTimes(page);
    const widths = await times.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
    expect(widths.length).toBeGreaterThan(1);
    expect(new Set(widths).size, `time widths ${widths.join(",")}`).toBe(1);
  });
});

/**
 * The seed closes at 20:00 Israel with an hour's lead, so in the evening today
 * has one time left (batch #6889, 19/12). Move to the first day with two.
 */
async function pickDayWithTwoTimes(page: Page): Promise<void> {
  const times = page.getByTestId("order-sheet-slot").getByRole("radio");
  const days = page.getByTestId("order-sheet-day").getByRole("radio");
  for (let i = 0; (await times.count()) < 2 && i < (await days.count()); i++) {
    // guard-ok: walks the row until a day has two times; no position is assumed
    if (await days.nth(i).isEnabled()) await days.nth(i).click();
  }
}

/** Clear the signed-in account's phone through the API the site itself calls. */
async function clearAccountPhone(page: Page): Promise<void> {
  await page.goto("/");
  const status = await page.evaluate(async () => {
    // eslint-disable-next-line no-restricted-syntax -- the session token, read to send one request
    const token = localStorage.getItem("token");
    const res = await fetch("/api/users/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ phone: null }),
    });
    return res.status;
  });
  expect(status).toBe(200);
}

/**
 * Repeats of this spec one backend can serve: each repeat sends two codes
 * (one per test that calls sendOrder) in each project (desktop and mobile
 * share one IP), and POST /product-orders/phone-code is 5/hour per IP
 * (MEH-3263), so one repeat already spends 4 of the 5.
 */
const CODE_REPEATS = 1;

/** Pick one of each product, open the sheet, fill it, send. Returns the status page URL. */
async function sendOrder(page: Page, who: { name: string; phone: string }): Promise<string> {
  // The PR burn-in runs a changed spec ×10 from one IP; from the third repeat
  // on the code route answered 429 and the code field never appeared (job
  // 154956054041: 5 of 20 passed, 15 timed out on the fill). Gated on the
  // run's repeat index, never on the page; the server limit stays.
  // So the burn-in runs the phone/code/order path in repeat 0 only; repeats
  // 1-9 skip both tests that call sendOrder and run the rest of the spec.
  // Not stubbed: POST /product-orders checks the code against the row the
  // real code route stored (services/product_order_phone.py check_code), and
  // is itself 20/hour per IP, so a stubbed code request cannot reach a real order.
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index (the code route's 5/hour per IP), not on the page
  test.skip(test.info().repeatEachIndex >= CODE_REPEATS, "the code route's 5/hour per IP: only the first repeat can send");
  await page.goto(`/${SLUG}`);
  const adds = page.getByTestId("order-add");
  await expect(adds).toHaveCount(2, { timeout: 20_000 });
  // The cart at 0, 1 and many: no bar, then «פריט אחד», then 3 items of two
  // products (25 × 2 + 30 = 80 ₪, the seed's prices).
  const bar = page.getByTestId("order-bar-open");
  await expect(bar).toHaveCount(0);
  // The loaf by its name: with no order set by the business, either product can come first.
  await adds.and(page.getByRole("button", { name: "חלת דמו להזמנה" })).click();
  await expect(bar).toContainText("פריט אחד");
  await page.getByTestId("order-plus").first().click();
  await expect(page.getByTestId("order-qty").first()).toHaveText("2");
  await expect(adds).toHaveCount(1); // the loaf is a stepper now
  await adds.first().click();
  await expect(bar).toContainText("3 פריטים");
  await expect(bar).toContainText("80");
  // MEH-4108: a reload keeps the cart (the saved cart, MEH-4069).
  await page.reload();
  await expect(page.getByTestId("order-qty")).toHaveCount(2, { timeout: 20_000 }); // both products are steppers again
  await expect(bar).toContainText("3 פריטים");
  await expect(bar).toContainText("80");
  await expectSeen(bar, "order bar"); // MEH-4131
  await bar.click();

  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible();
  // Two days from today on the Israel clock (MEH-4186: by date, not position),
  // so the cancel window (24 hours by default) is still open at the end of the
  // test; then its first time.
  await pickDay(sheet, israelDayPlus(2));
  const slot = sheet.getByTestId("order-sheet-slot").getByRole("radio").first();
  await slot.click();
  await expect(slot).toHaveAttribute("aria-checked", "true");
  // The day row follows the picked time, so this is the day of the order itself.
  await expect(
    sheet.getByTestId("order-sheet-day").locator(`[data-value="${israelDayPlus(2)}"]`),
    "the picked time must be on the picked day",
  ).toHaveAttribute("aria-checked", "true");
  await sheet.getByTestId("order-sheet-name").fill(who.name);
  await sheet.getByTestId("order-sheet-phone").fill(who.phone);
  // The WhatsApp code: the test numbers get TEST_CODE, and no message is sent.
  // POST /product-orders/phone-code is 5/hour per IP (MEH-3263), and each run
  // of this spec sends two, so sendOrder skips from the second repeat on.
  await sheet.getByTestId("order-sheet-send-code").click();
  await sheet.getByTestId("order-sheet-code").fill(TEST_CODE);
  const send = sheet.getByTestId("order-sheet-send");
  await expect(send).toBeEnabled({ timeout: 15_000 });
  await send.click();
  await page.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
  const statusUrl = page.url().replace(/^https?:\/\/[^/]+/, "");
  // MEH-4108: sending the order empties the saved cart.
  await page.goto(`/${SLUG}`);
  await expect(page.getByTestId("order-add")).toHaveCount(2, { timeout: 20_000 });
  await expect(page.getByTestId("order-bar-open")).toHaveCount(0);
  await page.goto(statusUrl);
  return statusUrl;
}

async function cancel(page: Page): Promise<void> {
  await page.getByTestId("order-cancel").click();
  await page.getByTestId("order-cancel-confirm").click();
  await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "cancelled");
}

/**
 * The running project's device and page settings, for a context built by hand
 * (a second identity in one test). It does not get the _cloudinary-stub page
 * fixture (load guard, image stub); the buyer's guest page does.
 */
function mobileOf(info: ReturnType<typeof test.info>) {
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, reducedMotion, ignoreHTTPSErrors } =
    info.project.use;
  return { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch, locale, timezoneId, reducedMotion, ignoreHTTPSErrors };
}

/**
 * A browser context logged in as the order-journey owner. One /auth/login per
 * run (mobile only), waited out on a 429 exactly as global-setup does; the
 * token and the cookie it is bound to travel together in the storageState.
 */
async function ownerContext(browser: Browser, page: Page): Promise<BrowserContext> {
  const password = process.env.DEMO_OWNER_PASSWORD || "";
  expect(password, "DEMO_OWNER_PASSWORD must be set for the order-journey owner").not.toBe("");
  const origin = new URL(page.url()).origin;
  const ctx = await request.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    const { response, attempts } = await withRateLimitRetry(() =>
      ctx.post("/api/auth/login", { data: { email: OWNER_EMAIL, password } }),
    );
    if (!response.ok()) throw new Error(loginFailureMessage("order-owner", OWNER_EMAIL, origin, response.status(), attempts));
    const { access_token: token } = await response.json();
    const state = await ctx.storageState();
    // The Vercel bypass cookie global-setup wrote (none on a local target).
    const bypass = JSON.parse(fs.readFileSync(fixturePath("bypass"), "utf8"));
    state.cookies = [...state.cookies, ...(bypass.cookies ?? [])];
    state.origins = [{ origin, localStorage: [{ name: "token", value: token }, { name: "cookieConsent", value: "essential" }] }];
    return browser.newContext({ storageState: state, ...mobileOf(test.info()), baseURL: origin });
  } finally {
    await ctx.dispose();
  }
}
