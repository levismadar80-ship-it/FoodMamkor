import { test, expect, type Locator } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, NONE, ownerContext, pickDay, israelDayPlus } from "./_delivery-days-shared";
import { ADD, orderCardOf, sendManualOrder } from "./_manual-order";

/**
 * Spec:     69-manual-order-free-line
 * Purpose:  An order the business adds by hand with a line that is not on its
 *           menu (MEH-4518). The free lines at none, one and many, each with
 *           the form closed and open; a bad name refused; the quantity in the
 *           total; one removed; Enter in the sheet's own form adds a line and
 *           does not send the order; the server stores the line with no
 *           product; the board's card shows it; the next «הוספת הזמנה», reached
 *           without a reload, starts with none.
 *           Unit tests held each part (tests/test_meh4518_free_item.py,
 *           __tests__/ManualFreeLines.test.jsx); nothing held them together.
 * Touches:  the PR run's own backend: /order-journey-demo and its owner
 *           (backend/scripts/seed_order_journey_demo.py). Each run adds one
 *           confirmed order there (a local DB that lives for one run).
 * Does NOT: run against staging or a preview (no business there takes
 *           orders). Runs in the Chromium phone project only: an owner adds a
 *           phone order on her phone, and each run spends one /auth/login.
 */

const CAKE = { name: "עוגת יום הולדת עם כיתוב", price: 250 };
const CANDLES = { name: "נרות זיקוקים", qty: 3, price: 12 };
const BOX = { name: "קופסת מתנה", price: 10 };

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
      const form = board.getByTestId("free-line-form");
      // None, closed.
      await expect(free).toHaveAttribute("data-count", "0", { timeout: 20_000 });
      await expect(form).toHaveCount(0);

      // The menu product, and its price as the bar shows it (not copied from the seed).
      await board.getByTestId("order-add").first().click();
      const bar = board.getByTestId("order-bar-open");
      const menu = await shekels(bar);

      // None, open: a one-letter name is refused, and nothing is added.
      await board.getByTestId("free-line-open").click();
      await board.getByTestId("free-line-name").fill("א");
      await board.getByTestId("free-line-add").click();
      await expect(form).toContainText("לפחות");
      await expect(free).toHaveAttribute("data-count", "0");

      // One, closed: the button adds it and closes the form.
      await board.getByTestId("free-line-name").fill(CAKE.name);
      await board.getByTestId("free-line-price").fill(String(CAKE.price));
      await board.getByTestId("free-line-add").click();
      await expect(free).toHaveAttribute("data-count", "1");
      await expect(form).toHaveCount(0);

      // One, open; then many, closed: Enter in a field adds, with its quantity.
      await board.getByTestId("free-line-open").click();
      await expect(form).toBeVisible();
      await expect(free).toHaveAttribute("data-count", "1");
      await board.getByTestId("free-line-name").fill(CANDLES.name);
      await board.getByTestId("free-line-qty").fill(String(CANDLES.qty));
      await board.getByTestId("free-line-price").fill(String(CANDLES.price));
      await board.getByTestId("free-line-price").press("Enter");
      await expect(free).toHaveAttribute("data-count", "2");
      await expect(form).toHaveCount(0);
      await expect.poll(() => shekels(bar)).toBe(menu + CAKE.price + CANDLES.qty * CANDLES.price);

      // Many, open, then cancelled: still two.
      await board.getByTestId("free-line-open").click();
      await expect(form).toBeVisible();
      await board.getByTestId("free-line-cancel").click();
      await expect(form).toHaveCount(0);
      await expect(free).toHaveAttribute("data-count", "2");

      // Remove the candles: back to one, and out of the total.
      await board.getByTestId("free-line").filter({ hasText: CANDLES.name }).getByTestId("free-line-remove").click();
      await expect(free).toHaveAttribute("data-count", "1");
      await expect.poll(() => shekels(bar)).toBe(menu + CAKE.price);

      await expect(bar).toBeInViewport();
      await bar.click();
      const sheet = board.getByTestId("order-sheet");
      await expect(sheet).toBeVisible();
      const inSheet = sheet.getByTestId("free-lines");
      await expect(inSheet).toHaveAttribute("data-count", "1");

      // Enter inside the sheet's own <form> adds the line; it must not send the
      // order. The form is filled first, so its send button is enabled and an
      // Enter that reached the form would submit it.
      await pickDay(sheet, israelDayPlus(2));
      await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
      await sheet.getByTestId("order-sheet-name").fill(buyer);
      await sheet.getByTestId("order-sheet-phone").fill("0501234567");
      await expect(sheet.getByTestId("order-sheet-send")).toBeEnabled({ timeout: 15_000 });
      const sent = board.waitForRequest((req) => /\/product-orders\/manual$/.test(new URL(req.url()).pathname) && req.method() === "POST", { timeout: 1_500 })
        .then(() => "sent", () => "none");
      await sheet.getByTestId("free-line-open").click();
      await sheet.getByTestId("free-line-name").fill(BOX.name);
      await sheet.getByTestId("free-line-price").fill(String(BOX.price));
      await sheet.getByTestId("free-line-price").press("Enter");
      await expect(inSheet).toHaveAttribute("data-count", "2");
      expect(await sent).toBe("none");
      await sheet.getByTestId("free-line").filter({ hasText: BOX.name }).getByTestId("free-line-remove").click();
      await expect(inSheet).toHaveAttribute("data-count", "1");

      const order = await sendManualOrder(board, sheet, { name: buyer, phone: "0501234567" });
      // The free line is stored as a line with no product, at its own price.
      const stored = order.items.find((line: { name: string }) => line.name === CAKE.name);
      expect(stored, JSON.stringify(order.items)).toBeTruthy();
      expect(stored.product_id ?? null).toBeNull();
      expect(stored.unit_price_agorot).toBe(CAKE.price * 100);
      expect(order.items).toHaveLength(2);

      const card = orderCardOf(board, buyer);
      await expect(card).toContainText(CAKE.name, { timeout: 20_000 });
      expect(await shekels(card.getByTestId("order-total"))).toBe(menu + CAKE.price);

      // The next «הוספת הזמנה», reached by its link (no reload, so the
      // in-memory list would survive): it starts with none.
      await board.getByTestId("manual-order-add").click();
      await expect(board).toHaveURL(new RegExp(`${ADD}$`));
      // The page left before is kept alive, hidden (cacheComponents): read the shown copy.
      const shown = board.getByTestId("free-lines").filter({ visible: true });
      await expect(shown).toHaveCount(1, { timeout: 20_000 });
      await expect(shown).toHaveAttribute("data-count", "0");
    } finally {
      await owner.close();
    }
  });
});

/** The shekel amount a bar or a total line shows (its last number before ₪). */
async function shekels(locator: Locator): Promise<number> {
  const text = (await locator.innerText()).replace(/[⁦-⁩,]/g, "");
  const found = [...text.matchAll(/(\d+(?:\.\d+)?)\s*₪/g)].pop();
  expect(found, `no ₪ amount in «${text}»`).toBeTruthy();
  return Number(found![1]);
}

