import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, MANY, NO_LOCAL_BACKEND, israelDayPlus, openSheet, ownerContext, pickDay } from "./_delivery-days-shared";
import { BOARD, orderCardOf, waitingCardOf } from "./_manual-order";
import { CAKE, buyerFor } from "./_persona-shared";
import { pickDate } from "./_pick-date";

/**
 * Spec:     99-custom-and-weekly-orders
 * Purpose:  The two orders that nothing walked from the buyer's own form to
 *           the hand-over (Sapir 27/12/2026: check whole orders). A custom
 *           request: written on the business page, priced by the owner,
 *           accepted on the order page, handed over. A weekly order: ticked in
 *           the form, marked weekly for both sides, and stopped by the buyer.
 * Touches:  the PR run's own backend: /cake-order-demo, /delivery-days-demo,
 *           their owners and the persona buyers (seed_persona_demos.py).
 * Does NOT: make the next week's order: an hourly job does, on the clock
 *           (tests/test_meh3933_order_repeats.py). Nor log a deposit
 *           (flows/76). Runs on a phone only: Chromium in
 *           every run, Safari's engine in the nightly job (e2e.yml every-form).
 * History:  MEH-4467 (creation, 27/12/2026).
 */

/** Seeded buyers that specs 75, 76 and 98 reach only from their sixth repeat. */
const CUSTOM_BUYER = 15;
const WEEKLY_BUYER = 5;
const REPEATS = 4;
const PRICE = "420";
const TEXT = "עוגת יום הולדת בשתי קומות, בלי אגוזים";

test.describe("custom and weekly orders, end to end (MEH-4467)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (the device), not the page: one owner login per run
  test.skip(({ isMobile }) => !isMobile, "the phone projects only");

  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index (a buyer of its own for each), not on the page
  test.beforeEach(() => test.skip(test.info().repeatEachIndex >= REPEATS, "a buyer of its own for four repeats only"));

  test.describe.configure({ timeout: 180_000 });

  test("a custom request: written, priced, accepted, handed over", async ({ page, browser }) => {
    const { buyer, name, close } = await signedIn(page, browser, CUSTOM_BUYER);
    const owner = await ownerContext(browser, new URL(page.url()).origin, CAKE.owner);
    try {
      await buyer.goto(`/${CAKE.slug}`);
      await buyer.getByTestId("custom-request-open").click();
      const sheet = buyer.getByTestId("custom-request-sheet");
      await sheet.getByTestId("custom-request-text").fill(TEXT);
      await sheet.getByTestId("custom-request-guests").fill("15");
      await pickDate(buyer, sheet.getByTestId("custom-request-day"), israelDayPlus(6));
      await sheet.getByTestId("custom-request-name").fill(name);
      await sheet.getByTestId("custom-request-send").click();
      await buyer.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
      await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", "pending");
      await expect(buyer.getByTestId("order-custom")).toContainText(TEXT);

      const board = await owner.newPage();
      await board.goto(BOARD);
      const waiting = await waitingCardOf(board, name);
      await expect(waiting.getByTestId("order-custom-note")).toContainText(TEXT);
      await waiting.getByTestId("order-action-price").click();
      const dialog = board.getByTestId("order-propose-dialog");
      await dialog.getByTestId("order-propose-handover-time-hour").selectOption("12");
      await dialog.getByTestId("order-propose-total").fill(PRICE);
      await dialog.getByLabel("מה כולל המחיר").fill("עוגה בשתי קומות, קרם וניל");
      await dialog.getByRole("button", { name: "שליחת מחיר", exact: true }).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });

      await expectStatus(buyer, "change_proposed");
      await expect(buyer.getByTestId("order-proposal")).toContainText(PRICE);
      await expect(buyer.getByTestId("order-proposal")).toContainText("12:00");
      await buyer.getByTestId("order-accept").click();
      await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", "confirmed", { timeout: 15_000 });
      await expect(buyer.getByTestId("order-code")).toBeVisible();

      await handOver(board, name);
      await expectStatus(buyer, "handed");
      await expect(buyer.getByTestId("order-cancel")).toHaveCount(0);
    } finally {
      await owner.close();
      await close();
    }
  });

  test("a weekly order: both sides see that it repeats, and the buyer stops it", async ({ page, browser }) => {
    const { buyer, name, close } = await signedIn(page, browser, WEEKLY_BUYER);
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const sheet = await openSheet(buyer, MANY.slug);
      await sheet.getByTestId("order-sheet-place").getByRole("radio").first().click();
      await pickDay(sheet, israelDayPlus(3));
      await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
      await sheet.getByTestId("order-sheet-name").fill(name);
      await sheet.getByTestId("order-sheet-repeat").check();
      await expect(sheet.getByTestId("order-sheet-repeat-hint")).toBeVisible();
      await expect(sheet.getByTestId("order-sheet-send")).toBeEnabled({ timeout: 15_000 });
      await sheet.getByTestId("order-sheet-send").click();
      await buyer.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
      await expect(buyer.getByTestId("order-repeat")).toBeVisible();

      const board = await owner.newPage();
      await board.goto(BOARD);
      const waiting = await waitingCardOf(board, name);
      await expect(waiting.getByTestId("order-repeat-badge")).toBeVisible();
      await waiting.getByTestId("order-action-confirm").click();
      await expect(waiting).toHaveCount(0, { timeout: 15_000 });

      await expectStatus(buyer, "confirmed");
      await buyer.getByTestId("order-repeat-stop").click();
      await buyer.getByTestId("order-repeat-stop-confirm").click();
      // Only the coming weeks stop: this week's order stands, on both sides.
      await expect(buyer.getByTestId("order-repeat-stopped")).toBeVisible({ timeout: 15_000 });
      await expectStatus(buyer, "confirmed");
      await board.reload();
      await board.getByTestId("orders-tab-confirmed").click();
      await expect(orderCardOf(board, name)).toHaveAttribute("data-status", "confirmed", { timeout: 20_000 });
      await expect(orderCardOf(board, name).getByTestId("order-repeat-badge")).toContainText("שנעצרה");
    } finally {
      await owner.close();
      await close();
    }
  });
});

/** A seeded buyer's own page, and a name no other order carries. */
async function signedIn(page: Page, browser: Browser, first: number) {
  await page.goto("/");
  const seeded = await buyerFor(browser, new URL(page.url()).origin, first);
  await seeded.context.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
  return { buyer: await seeded.context.newPage(), name: `בדיקה ${randomUUID().slice(0, 8)}`, close: () => seeded.context.close() };
}

/** What her page says after a reload (it also refreshes itself, every 30 s). */
async function expectStatus(buyer: Page, status: string) {
  await buyer.reload();
  await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", status, { timeout: 15_000 });
}

/** «נמסר» on the owner's confirmed card. */
async function handOver(board: Page, name: string) {
  await board.reload();
  await board.getByTestId("orders-tab-confirmed").click();
  const card = orderCardOf(board, name);
  await expect(card).toHaveAttribute("data-status", "confirmed", { timeout: 20_000 });
  // The order is for a later day, so «נמסרה ללקוח» waits under «עוד».
  await card.getByTestId("order-more-toggle").click();
  await card.getByTestId("order-action-handed").click();
  const dialog = board.getByTestId("order-handed-dialog");
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
}
