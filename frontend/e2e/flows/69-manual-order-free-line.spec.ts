import { test, expect, type Page } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, NONE, NONE_FIRST, ownerContext, pickDay, israelDayPlus } from "./_delivery-days-shared";

/**
 * Spec:     69-manual-order-free-line
 * Purpose:  An order the business adds by hand with a line that is not on its
 *           menu (MEH-4518): «הוספת הזמנה» → a menu product and free lines
 *           (none, one, many; the form closed and open; a bad name refused;
 *           one removed) → the sheet totals them → the server stores the
 *           free line with no product → the board's card shows it → the next
 *           «הוספת הזמנה» starts with no free lines.
 *           Unit tests held each part (tests/test_meh4518_free_item.py,
 *           __tests__/ManualFreeLines.test.jsx); nothing held them together.
 * Touches:  the PR run's own backend: /order-journey-demo and its owner
 *           (backend/scripts/seed_order_journey_demo.py). Each run adds one
 *           confirmed order there (a local DB that lives for one run).
 * Does NOT: run against staging or a preview (no business there takes
 *           orders). Runs in the Chromium phone project only: an owner adds a
 *           phone order on her phone, and each run spends one /auth/login.
 */

const ADD = "/producer/dashboard/orders/new";
const MENU_PRICE = 25; // seed_order_journey_demo PRODUCTS[0]
const CAKE = { name: "עוגת יום הולדת עם כיתוב", price: 250 };
const CANDLES = { name: "נרות זיקוקים", qty: 3, price: 12 };

test.describe("manual order with a free line (MEH-4518)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 120_000 });

  test("free lines are added, refused, removed, totalled, stored and shown on the board", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, NONE.owner);
    try {
      const board = await owner.newPage();
      const buyer = `טלפון ${Date.now()}`;
      await board.goto(ADD);
      const free = board.getByTestId("free-lines");
      // 0 lines, form closed.
      await expect(free).toHaveAttribute("data-count", "0", { timeout: 20_000 });
      await expect(board.getByTestId("free-line-form")).toHaveCount(0);

      await board.getByTestId("order-add").first().click();

      // A one-letter name is refused, and nothing is added.
      await board.getByTestId("free-line-open").click();
      await board.getByTestId("free-line-name").fill("א");
      await board.getByTestId("free-line-add").click();
      await expect(board.getByTestId("free-line-form")).toContainText("לפחות");
      await expect(free).toHaveAttribute("data-count", "0");

      // One line: the button adds it and closes the form.
      await board.getByTestId("free-line-name").fill(CAKE.name);
      await board.getByTestId("free-line-price").fill(String(CAKE.price));
      await board.getByTestId("free-line-add").click();
      await expect(free).toHaveAttribute("data-count", "1");
      await expect(board.getByTestId("free-line-form")).toHaveCount(0);

      // Many: Enter in a field adds (it must not submit anything else).
      await board.getByTestId("free-line-open").click();
      await board.getByTestId("free-line-name").fill(CANDLES.name);
      await board.getByTestId("free-line-qty").fill(String(CANDLES.qty));
      await board.getByTestId("free-line-price").fill(String(CANDLES.price));
      await board.getByTestId("free-line-price").press("Enter");
      await expect(free).toHaveAttribute("data-count", "2");
      await expect(board.getByTestId("order-sheet")).toHaveCount(0);

      // Remove the candles: back to one.
      await board.getByTestId("free-line").filter({ hasText: CANDLES.name }).getByTestId("free-line-remove").click();
      await expect(free).toHaveAttribute("data-count", "1");

      const total = MENU_PRICE + CAKE.price;
      const bar = board.getByTestId("order-bar-open");
      await expect(bar).toContainText(String(total));
      await bar.click();
      const sheet = board.getByTestId("order-sheet");
      await expect(sheet).toBeVisible();
      await expect(sheet).toContainText(CAKE.name);

      await pickDay(sheet, israelDayPlus(2));
      const slot = sheet.getByTestId("order-sheet-slot").getByRole("radio").first();
      await expect(slot).toContainText(NONE_FIRST);
      await slot.click();
      await sheet.getByTestId("order-sheet-name").fill(buyer);
      await sheet.getByTestId("order-sheet-phone").fill("0501234567");
      const send = sheet.getByTestId("order-sheet-send");
      await expect(send).toBeEnabled({ timeout: 15_000 });
      const created = board.waitForResponse((res) => /\/product-orders\/manual$/.test(new URL(res.url()).pathname) && res.request().method() === "POST");
      await send.click();
      const answer = await created;
      expect(answer.status(), await answer.text()).toBe(201);
      const order = await answer.json();
      // The free line is stored as a line with no product, at its own price.
      const stored = order.items.find((line: { name: string }) => line.name === CAKE.name);
      expect(stored, JSON.stringify(order.items)).toBeTruthy();
      expect(stored.product_id ?? null).toBeNull();
      expect(stored.unit_price_agorot).toBe(CAKE.price * 100);
      expect(order.items).toHaveLength(2);
      await expect(board.getByTestId("manual-order-added")).toBeVisible({ timeout: 20_000 });

      await expect(cardOf(board, buyer)).toContainText(CAKE.name, { timeout: 20_000 });
      await expect(cardOf(board, buyer).getByTestId("order-total")).toContainText(String(total));

      // A new «הוספת הזמנה» starts empty: the free lines did not outlive the send.
      await board.goto(ADD);
      await expect(board.getByTestId("free-lines")).toHaveAttribute("data-count", "0", { timeout: 20_000 });
    } finally {
      await owner.close();
    }
  });
});

/** The board's card of one buyer, on whichever tab it sits. */
function cardOf(page: Page, name: string) {
  return page.getByTestId("order-card").filter({ hasText: name });
}
