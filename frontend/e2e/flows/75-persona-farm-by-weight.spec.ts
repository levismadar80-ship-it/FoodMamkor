import { randomUUID } from "node:crypto";
import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, israelDayPlus, ownerContext } from "./_delivery-days-shared";
import { BOARD, orderCardOf as cardOf } from "./_manual-order";
import { FARM, FARM_BUYERS, buyerFor, buyerOrder, type Buyer } from "./_persona-shared";

/**
 * Spec:     75-persona-farm-by-weight
 * Purpose:  A farm's day (MEH-3962 persona days, Sapir 9/12: «כאילו אתה אופה
 *           עוגיות אמיתי», for every kind of business): a customer orders 300 g
 *           of cherry tomatoes, 2 kg of potatoes and an egg tray for the day
 *           after tomorrow. The farmer sees the amounts as weights, not counts,
 *           on the card and in «מה להכין», weighs, confirms with the real price
 *           (lower than the estimate), and the customer's «ההזמנות שלי» shows
 *           that price. Spec 74 covers the counted baker; this is the kilo.
 * Touches:  the PR run's own backend: /farm-by-weight-demo, its owner and the
 *           persona buyers (backend/scripts/seed_persona_demos.py). Adds one
 *           order a run, each run from its own buyer (a verified phone orders
 *           without a code 3 times an hour, and a burn-in repeats it ten times).
 * Does NOT: open the business page's order sheet (spec 57 does, for counted
 *           products): the customer orders through the same API the sheet
 *           calls. Runs in the Chromium phone project only: one owner login.
 */

const PRODUCTS = { tomatoes: "עגבניות שרי במשקל", potatoes: "תפוחי אדמה במשקל", eggs: "תבנית ביצים" };
// 3 × 8 ₪ per 100 g + 2 × 9 ₪ a kilo + 32 ₪ a tray (the seed's FARM_PRODUCTS).
const ESTIMATE_AGOROT = 7400;
const WEIGHED_AGOROT = 7150;

test.describe("a farm that sells by weight (MEH-3962)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 180_000 });

  test("weights on the card and the prep list, confirmed at the weighed price", async ({ page, browser }) => {
    await page.goto("/");
    const origin = new URL(page.url()).origin;
    const buyer = await buyerFor(browser, origin, FARM_BUYERS);
    const owner = await ownerContext(browser, origin, FARM.owner);
    try {
      const name = `רונית ${Date.now().toString(36)}`;
      const id = await placeOrder(buyer, name);

      const board = await owner.newPage();
      await board.goto(BOARD);
      await board.getByTestId("orders-tab-waiting").click();
      const card = cardOf(board, name);
      await expect(card).toHaveCount(1, { timeout: 20_000 });
      await expect(card).toHaveAttribute("data-status", "pending");
      const lines = card.getByTestId("order-lines");
      const tomatoes = lines.getByRole("listitem").filter({ hasText: PRODUCTS.tomatoes });
      const potatoes = lines.getByRole("listitem").filter({ hasText: PRODUCTS.potatoes });
      await expect(tomatoes).toContainText("300 גרם");
      await expect(potatoes).toContainText("2 ק״ג");
      await expect(lines).toContainText(PRODUCTS.eggs);
      // A counted egg tray can legitimately show ×; a weighed item must not.
      await expect(tomatoes).not.toContainText("×");
      await expect(potatoes).not.toContainText("×");

      // «מה להכין» sums the week's orders: a weight, never a count, for the kilo line.
      const prep = board.getByTestId("orders-prep-line").filter({ hasText: PRODUCTS.potatoes }).first();
      await expect(prep).toContainText("ק״ג");
      await expect(prep).not.toContainText("×");

      // She weighs: the dialog offers the estimate, she sends the real price.
      await card.getByTestId("order-action-confirm").click();
      const dialog = board.getByTestId("order-confirm-dialog");
      const price = dialog.getByLabel("מחיר סופי אחרי שקילה");
      await expect(price).toHaveValue(/^74(\.00?)?$/);
      await price.fill("71.50");
      await dialog.getByRole("button", { name: "שליחה" }).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      await board.getByTestId("orders-tab-confirmed").click();
      await expect(card).toHaveAttribute("data-status", "confirmed", { timeout: 15_000 });
      await expect(card.getByTestId("order-total")).toContainText(/71[.,]5/);

      const seen = await buyerOrder(buyer, id);
      expect(seen.status).toBe("confirmed");
      expect(seen.final_total_agorot).toBe(WEIGHED_AGOROT);
    } finally {
      await owner.close();
      await buyer.context.close();
    }
  });
});

/** The customer's order for the day after tomorrow; returns its id. */
async function placeOrder(buyer: Buyer, name: string): Promise<string> {
  const http = buyer.context.request; // not "api": the API contract audit reads api.get(...) as the app client
  const producer = await (await http.get(`/api/producers/by-slug/${FARM.slug}`)).json();
  const menu = await (await http.get(`/api/producers/${producer.id}/order-menu`)).json();
  const day = israelDayPlus(2);
  const slot = menu.slots.find(
    (s: { start: string; fulfilment: string }) =>
      s.fulfilment === "pickup" &&
      new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(s.start)) === day,
  );
  expect(slot, `a pickup time on ${day}`).toBeTruthy();
  const idOf = (product: string) => {
    const found = menu.products.find((p: { name: string }) => p.name === product);
    expect(found, product).toBeTruthy();
    return found.id;
  };
  const res = await http.post("/api/product-orders", {
    headers: buyer.headers,
    data: {
      producer_id: producer.id,
      items: [
        { product_id: idOf(PRODUCTS.tomatoes), qty: 3 },
        { product_id: idOf(PRODUCTS.potatoes), qty: 2 },
        { product_id: idOf(PRODUCTS.eggs), qty: 1 },
      ],
      fulfilment: "pickup",
      slot_start: slot.start,
      pickup_location_id: slot.location_id ?? undefined,
      customer_name: name,
      phone: buyer.phone,
      idempotency_key: randomUUID(),
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const order = await res.json();
  expect(order.estimated_total_agorot).toBe(ESTIMATE_AGOROT);
  return order.id;
}
