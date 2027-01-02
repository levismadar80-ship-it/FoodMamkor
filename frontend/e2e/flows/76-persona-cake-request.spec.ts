import { randomUUID } from "node:crypto";
import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, israelDayPlus, ownerContext } from "./_delivery-days-shared";
import { BOARD, orderCardOf as cardOf, waitingCardOf } from "./_manual-order";
import { CAKE, CAKE_BUYERS, buyerFor, buyerOrder, type Buyer } from "./_persona-shared";

/**
 * Spec:     76-persona-cake-request
 * Purpose:  A made-to-order cake maker's day (MEH-3962 persona days, Sapir
 *           9/12): a customer asks for a birthday cake for 12, five days ahead
 *           («בקשה אישית», no price yet). The baker reads the request on the
 *           card, answers with a price and an hour, the customer accepts, and
 *           the baker logs a half deposit by Bit and sees what is still owed.
 *           Spec 74 covers the counted baker, 75 the farm by weight.
 * Touches:  the PR run's own backend: /cake-order-demo, its owner and the
 *           persona buyers (backend/scripts/seed_persona_demos.py). Adds one
 *           request a run, each run from its own buyer (a verified phone sends
 *           without a code 3 times an hour, and a burn-in repeats it ten times).
 * Does NOT: open the business page's request form: the customer sends through
 *           the same API it calls. Runs in the Chromium phone project only.
 */

const PRICE = "350";
const NOTE = "עוגת שכבות שוקולד ותות, כיתוב \"מזל טוב נועה\"";

test.describe("a cake maker that takes custom requests (MEH-3962)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 180_000 });

  test("request, price and hour, accepted, half deposit, what is owed", async ({ page, browser }) => {
    await page.goto("/");
    const origin = new URL(page.url()).origin;
    const buyer = await buyerFor(browser, origin, CAKE_BUYERS);
    const owner = await ownerContext(browser, origin, CAKE.owner);
    try {
      const name = `נועה ${Date.now().toString(36)}`;
      const id = await sendRequest(buyer, name);

      const board = await owner.newPage();
      await board.goto(BOARD);
      const waiting = await waitingCardOf(board, name);
      const card = cardOf(board, name);
      await expect(waiting.getByTestId("order-custom")).toContainText("בקשה אישית ל-12 מוזמנים");
      await expect(waiting.getByTestId("order-custom-note")).toContainText("מזל טוב נועה");
      await expect(waiting.getByTestId("order-total")).toContainText("מחכה למחיר שלכם");

      // Her answer: the price, what it includes, and the hour to collect it.
      await waiting.getByTestId("order-action-price").click();
      const dialog = board.getByTestId("order-propose-dialog");
      await dialog.getByTestId("order-propose-handover-time-hour").selectOption("12");
      await dialog.getByTestId("order-propose-total").fill(PRICE);
      await dialog.getByLabel("מה כולל המחיר").fill("עוגת שכבות ל-12, כולל הכיתוב וקופסה");
      await dialog.getByRole("button", { name: "שליחת מחיר" }).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      // The price is out: it moved to the list that waits for the customer.
      await expect(waiting).toHaveCount(0);
      await board.getByTestId("orders-tab-proposed").click();
      await expect(card).toHaveAttribute("data-status", "change_proposed", { timeout: 15_000 });
      await expect(card.getByTestId("order-total")).toContainText(PRICE);

      await accept(buyer, id);

      // Accepted: confirmed at her price; half now by Bit, the rest owed.
      await board.reload();
      await board.getByTestId("orders-tab-confirmed").click();
      await expect(card).toHaveAttribute("data-status", "confirmed", { timeout: 20_000 });
      await card.getByTestId("order-pay-toggle").click();
      await card.getByTestId("order-payment-add").click();
      await card.getByTestId("order-payment-amount").fill("175");
      await card.getByTestId("order-payment-method").getByRole("radio", { name: "ביט" }).click();
      await card.getByTestId("order-payment-save").click();
      await expect(card.getByTestId("order-payments-progress")).toContainText("שולמו 175 ₪ מתוך 350 ₪", { timeout: 15_000 });
      await expect(card.getByTestId("order-payments-left")).toContainText("יתרה לתשלום: 175 ₪");
    } finally {
      await owner.close();
      await buyer.context.close();
    }
  });
});

/** The customer's request for a cake five days ahead; returns its id. */
async function sendRequest(buyer: Buyer, name: string): Promise<string> {
  const http = buyer.context.request; // not "api": the API contract audit reads api.get(...) as the app client
  const producer = await (await http.get(`/api/producers/by-slug/${CAKE.slug}`)).json();
  const res = await http.post("/api/product-orders/custom", {
    headers: buyer.headers,
    data: {
      producer_id: producer.id,
      day: israelDayPlus(5),
      guests: 12,
      text: NOTE,
      fulfilment: "pickup",
      customer_name: name,
      phone: buyer.phone,
      idempotency_key: randomUUID(),
    },
  });
  expect(res.status(), await res.text()).toBe(201);
  const order = await res.json();
  expect(order.is_custom).toBe(true);
  return order.id;
}

/** «מאשרים» on the proposed price, as the buyer's order page sends it. */
async function accept(buyer: Buyer, id: string) {
  const res = await buyer.context.request.post("/api/product-orders/status/accept-change", {
    headers: buyer.headers,
    data: { order_id: id },
  });
  expect(res.status(), await res.text()).toBe(200);
  const seen = await buyerOrder(buyer, id);
  expect(seen.status).toBe("confirmed");
  expect(seen.final_total_agorot).toBe(Number(PRICE) * 100);
}
