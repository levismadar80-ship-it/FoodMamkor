import { test, expect, type Page } from "./_cloudinary-stub";
import { holdWrites, rapidTaps, HEBREW } from "./_real-touch";
import { pickDay, israelDayPlus } from "./_delivery-days-shared";

/**
 * Spec:     69-send-once-and-offline (MEH-4300 parts C and D)
 * Purpose:  What a real finger and a real phone network do to a send button.
 *           C: two taps inside 100 ms, and a third while the request is out,
 *              send ONE write.
 *           D: a send with the network gone shows a Hebrew error, keeps what
 *              was typed, and a second tap once the network is back works.
 *           Every other spec taps a send button once, on a fast local network.
 * Surfaces: the footer newsletter (every page, no login) and the order sheet
 *           (the buyer's «שליחת הבקשה», flows/57's business).
 * Stubs:    the write itself is answered by the test (`holdWrites`), the
 *           MEH-1968 exception (e2e/CLAUDE.md), all three conditions hold:
 *           (1) the subject is the page's handling of the taps and of a failed
 *           request, never what the backend computes; (2) both answers are
 *           pinned contracts (POST /newsletter → 201, POST /product-orders →
 *           `SentOrder` in lib/order-sheet.js, generated from OpenAPI);
 *           (3) the real routes are rate limited per IP (newsletter 5/hour,
 *           marketing.py; the order code 5/hour), so ten burn-in runs against
 *           them would be refused, not tested. The order sheet's quote, menu
 *           and business are the real backend's.
 * Control:  every tap was sent while the first request was still held
 *           unanswered (the moment that matters; not a wall-clock budget,
 *           testing.md MEH-2972), the tap point is on the button, and a dead
 *           harness would count 0 writes, which fails as loudly as 2. The two
 *           back-to-back taps reach the page ~20-60 ms apart (the card's
 *           «inside 100 ms»); the gap is attached to the run, not asserted.
 * Gate:     the order sheet runs where flows/57 runs (a PR run's local
 *           backend, which seeds the order-taking business); the newsletter
 *           everywhere.
 * History:  MEH-4300 (creation).
 */

const API = process.env.E2E_API_URL || "";
const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
const EMAIL = "real-touch@example.com";
const ORDER_SLUG = "order-journey-demo";
const ORDER_ANSWER = { id: "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b", status_token: "example-status-token" };
/** How long the first write is held unanswered (a phone network's second). */
const HOLD_MS = 1_500;

test.use({ loadGuard: "errors" }); // a refused request logs a network error by design (part D)

async function openNewsletter(page: Page) {
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  await page.goto("/");
  const field = page.locator("#footer-newsletter-email");
  await field.scrollIntoViewIfNeeded({ timeout: 20_000 });
  await field.fill(EMAIL);
  return { field, send: page.locator("#newsletter button[type=submit]"), note: page.locator("#newsletter [role=status]") };
}

async function openOrderSheet(page: Page) {
  await page.goto(`/${ORDER_SLUG}`);
  const adds = page.getByTestId("order-add");
  await expect(adds).toHaveCount(2, { timeout: 20_000 });
  await adds.first().click();
  await expect(page.getByTestId("order-bar-open")).toBeInViewport();
  await page.getByTestId("order-bar-open").click();
  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible();
  await pickDay(sheet, israelDayPlus(2));
  await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
  await sheet.getByTestId("order-sheet-name").fill("בודקת מגע");
  await sheet.getByTestId("order-sheet-phone").fill("0500000093");
  // The code request is stubbed too: the code route is 5/hour per IP.
  await page.route("**/api/product-orders/phone-code", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await sheet.getByTestId("order-sheet-send-code").click();
  await sheet.getByTestId("order-sheet-code").fill("246810");
  const send = sheet.getByTestId("order-sheet-send");
  await expect(send, "the send button never enabled (no quote?)").toBeEnabled({ timeout: 15_000 });
  return { field: sheet.getByTestId("order-sheet-name"), send, sheet };
}

test.describe("send once (MEH-4300 C)", () => {
  test("newsletter: a double tap sends one subscription", async ({ page }) => {
    const { send, note } = await openNewsletter(page);
    const writes = await holdWrites(page, "**/api/newsletter", "POST", () => ({ status: 201, body: {} }), HOLD_MS);
    const taps = await rapidTaps(page, send);
    test.info().annotations.push({ type: "tap gap (ms)", description: String(taps.gapMs) });
    expect(writes.firstAt(), "control: the first tap sent nothing").not.toBeNull();
    expect(taps.lastSentAt - writes.firstAt()!, "control: every tap was sent while the first request was held").toBeLessThan(HOLD_MS);
    await expect(note).toContainText(HEBREW, { timeout: 10_000 });
    // Every tap was sent before the answer, so every write they made was
    // intercepted by now: no wait for a late one.
    expect(writes.count(), "POST /newsletter requests that left the browser").toBe(1);
  });

  test("order sheet: a double tap sends one order", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), as flows/57: only a PR run's local backend seeds the order-taking business
    test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL)");
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move: buyers order on the phone
    test.skip(info.project.name !== "mobile", "the phone project only");
    test.setTimeout(90_000);
    const { send } = await openOrderSheet(page);
    const writes = await holdWrites(page, "**/api/product-orders", "POST", () => ({ status: 201, body: ORDER_ANSWER }), HOLD_MS);
    const taps = await rapidTaps(page, send);
    test.info().annotations.push({ type: "tap gap (ms)", description: String(taps.gapMs) });
    expect(writes.firstAt(), "control: the first tap sent nothing").not.toBeNull();
    expect(taps.lastSentAt - writes.firstAt()!, "control: every tap was sent while the first request was held").toBeLessThan(HOLD_MS);
    await page.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
    expect(writes.count(), "POST /product-orders requests that left the browser").toBe(1);
  });
});

test.describe("network drop mid-send (MEH-4300 D)", () => {
  test("newsletter offline: Hebrew error, the email stays, the retry works", async ({ page, context }) => {
    const { field, send, note } = await openNewsletter(page);
    await context.setOffline(true);
    await send.click();
    await expect(note, "no message after a send with no network").toContainText(HEBREW, { timeout: 15_000 });
    await expect(field, "the typed email was lost").toHaveValue(EMAIL);
    await expect(send).toBeEnabled();
    await context.setOffline(false);
    const writes = await holdWrites(page, "**/api/newsletter", "POST", () => ({ status: 201, body: {} }), 0);
    const failed = (await note.textContent()) ?? "";
    await send.click();
    await expect.poll(() => writes.count(), { message: "the retry never left the browser" }).toBe(1);
    await expect(note, "the retry's answer never replaced the error").not.toHaveText(failed, { timeout: 10_000 });
  });

  test("order sheet aborted: Hebrew error, the form stays, the retry sends", async ({ page }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), as flows/57
    test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL)");
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "mobile", "the phone project only");
    test.setTimeout(90_000);
    const { field, send, sheet } = await openOrderSheet(page);
    let aborted = 0;
    await page.route("**/api/product-orders", (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      aborted += 1;
      return r.abort("internetdisconnected");
    });
    await send.click();
    await expect.poll(() => aborted, { message: "control: the send never reached the network" }).toBe(1);
    await expect(sheet, "no Hebrew error in the sheet after a dropped send").toContainText(/לא נשלחה|נסו שוב|אפשר לנסות/, { timeout: 15_000 });
    await expect(field, "the typed name was lost").toHaveValue("בודקת מגע");
    await expect(send).toBeEnabled();
    await page.unroute("**/api/product-orders");
    const writes = await holdWrites(page, "**/api/product-orders", "POST", () => ({ status: 201, body: ORDER_ANSWER }), 0);
    await send.click();
    await page.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
    expect(writes.count(), "the retry's writes").toBe(1);
  });
});
