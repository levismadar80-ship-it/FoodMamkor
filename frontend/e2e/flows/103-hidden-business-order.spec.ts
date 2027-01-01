import { test, expect } from "./_cloudinary-stub";
import { ensureFreshFixture, fixturePath } from "../auth-fixture";
import { LOCAL_BACKEND, deviceOf, israelDayPlus, ownerContext, pickDay } from "./_delivery-days-shared";
import { BOARD, orderCardOf, waitingCardOf } from "./_manual-order";

/**
 * Spec:     103-hidden-business-order
 * Purpose:  A whole order from the hidden test business («עסק בדיקה»): the QA
 *           admin sends it, the owner confirms it, the admin cancels it, and a
 *           visitor can't open the business at all. The same steps are walked
 *           by hand on the live site's «סיון» after every version.
 * Touches:  /producer/<HIDDEN_ID>, its owner and the QA admin's phone
 *           (backend/scripts/seed_order_journey_demo.py). The phone is a
 *           verified one, so no WhatsApp code is spent, and the owner is a test
 *           account, so the order messages nobody.
 * Does NOT: run against staging yet: the business is written there by hand once
 *           this file has landed; the next PR lifts the gate and adds the file
 *           to e2e/after-landing.txt. Runs on a phone only: one owner login.
 * History:  MEH-4467 (creation; Sapir 30/12/2026, «סיון» on the test site too).
 */
const HIDDEN_ID = "5e0a4467-0000-4000-8000-000000000001"; // the seed's HIDDEN_ID
const OWNER = "hidden-order-owner@example.com";

test.describe("an order from the hidden test business (MEH-4467)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, "staging has no hidden test business yet");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (the device), not the page
  test.skip(({ isMobile }) => !isMobile, "the phone projects only (one owner login)");
  test.describe.configure({ timeout: 120_000 });

  test("an admin orders, the owner confirms, the admin cancels; a visitor sees no business", async ({ page, browser, baseURL }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index: from the 4th order an hour to one phone the server asks for a code
    test.skip(test.info().repeatEachIndex > 0, "3 orders an hour to one phone without a code");
    const origin = new URL(baseURL!).origin;
    expect((await page.request.get(`/api/producers/${HIDDEN_ID}`)).status(), "a visitor").toBe(404);

    await ensureFreshFixture("admin");
    const buyer = await browser.newContext({ storageState: fixturePath("admin"), ...deviceOf(test.info()), baseURL: origin });
    const owner = await ownerContext(browser, origin, OWNER);
    try {
      const shop = await buyer.newPage();
      await shop.goto(`/producer/${HIDDEN_ID}?preview=1`);
      const add = shop.getByTestId("order-add").first();
      await expect(add).toBeVisible({ timeout: 20_000 });
      await add.click();
      await expect(shop.getByTestId("order-bar-open")).toBeInViewport();
      await shop.getByTestId("order-bar-open").click();

      const sheet = shop.getByTestId("order-sheet");
      // Two days ahead: the time to cancel is still open at the end.
      await pickDay(sheet, israelDayPlus(2));
      await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
      const name = `בדיקה ${Date.now()}`;
      await sheet.getByTestId("order-sheet-name").fill(name);
      await expect(sheet.getByTestId("order-sheet-phone")).toHaveValue(/\d{9,}/);
      await expect(sheet.getByTestId("order-sheet-send-code")).toHaveCount(0);
      await sheet.getByTestId("order-sheet-send").click();
      await shop.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
      const status = shop.getByTestId("order-status");
      await expect(status).toHaveAttribute("data-status", "pending");

      const board = await owner.newPage();
      await board.goto(`${BOARD}?tab=orders`);
      const waiting = await waitingCardOf(board, name);
      await waiting.getByTestId("order-action-confirm").click();
      await expect(waiting).toHaveCount(0);
      await board.getByTestId("orders-tab-confirmed").click();
      await expect(orderCardOf(board, name)).toHaveAttribute("data-status", "confirmed");

      await shop.reload();
      await expect(status).toHaveAttribute("data-status", "confirmed");
      await shop.getByTestId("order-cancel").click();
      await shop.getByTestId("order-cancel-confirm").click();
      await expect(status).toHaveAttribute("data-status", "cancelled");
    } finally {
      await buyer.close();
      await owner.close();
    }
  });
});
