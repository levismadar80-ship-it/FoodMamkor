import { test, expect, type Page, type BrowserContext } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, NONE, israelDayPlus, ownerContext, tokenOf } from "./_delivery-days-shared";
import { BOARD, addManualOrder, orderCardOf as cardOf } from "./_manual-order";

/**
 * Spec:     74-owner-orders-day
 * Purpose:  A baker's day with the Cake it-style tools (MEH-3962, Sapir 9/12:
 *           «כאילו אתה אופה עוגיות אמיתי»), end to end against the real
 *           backend: she has entered what a product costs her, takes the same
 *           customer's order twice by «הוספת הזמנה», and then on the board
 *           sees «לקוח חוזר · שתי הזמנות» and «הרווח מההזמנה אחרי עלות המוצרים», logs a
 *           deposit by Bit and reads what is left to pay, finds the order in
 *           «לפי תאריך» on its day, downloads the month's payments for the
 *           accountant, and makes the private calendar link: the feed has the
 *           first name and the items, never the phone or the last name.
 *           Each piece had unit tests only.
 * Touches:  the PR run's own backend: /order-journey-demo and its owner
 *           (backend/scripts/seed_order_journey_demo.py). Sets a cost on its
 *           products (owner-only; other specs never read it), adds two
 *           orders, and leaves the calendar link off at the end.
 * Does NOT: cover a product sold by weight: adding one to the shared demo
 *           menu would move «the first product» other specs pick. That line
 *           (300 g, not «3 ×») is held by tests/test_meh3962_weighed_lines.py
 *           and __tests__/OrderWeighedLine.test.jsx.
 *           Runs in the Chromium phone project only: one owner login.
 */

const COST = { cost_materials_agorot: 1000, cost_labour_agorot: 500 };

test.describe("a baker's day with orders (MEH-3962)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 180_000 });

  test("repeat customer, what is left, deposit, by date, month file, calendar link", async ({ page, browser }) => {
    await page.goto("/");
    const origin = new URL(page.url()).origin;
    const owner = await ownerContext(browser, origin, NONE.owner);
    try {
      await setCost(owner);
      const board = await owner.newPage();
      const stamp = Date.now().toString(36);
      // A phone of this run only, so the repeat count is exactly two.
      const phone = `054${String(Date.now()).slice(-7)}`;
      const name = `רונית ${stamp}`;
      await addManualOrder(board, { name, phone });
      await addManualOrder(board, { name, phone });

      await board.goto(BOARD);
      await board.getByTestId("orders-tab-confirmed").click();
      const card = cardOf(board, name).first();
      await expect(card).toBeVisible({ timeout: 20_000 });
      // One of the two cards is her second order; the newest is listed with the count.
      await expect(cardOf(board, name).getByTestId("order-repeat-customer").first()).toContainText("שתי הזמנות");
      await expect(card.getByTestId("order-margin")).toContainText(/הרווח מההזמנה אחרי עלות המוצרים: \d+\s₪/); // \s: a no-break space before ₪ (MEH-3816)

      // A deposit by Bit: «שולמו 10 ₪ מתוך …» and what is left, by the pickup day.
      await card.getByTestId("order-pay-toggle").click();
      await card.getByTestId("order-payment-add").click();
      await card.getByTestId("order-payment-amount").fill("10");
      await card.getByTestId("order-payment-method").getByRole("radio", { name: "ביט" }).click();
      await card.getByTestId("order-payment-save").click();
      await expect(card.getByTestId("order-payments-progress")).toContainText("שולמו 10 ₪ מתוך", { timeout: 15_000 });
      await expect(card.getByTestId("order-payments-left")).toContainText("יתרה לתשלום");
      await expect(card.getByTestId("order-payment-row")).toContainText("ביט");

      await byDate(board, name);
      await monthFile(board, name);
      await calendarLink(board, owner, { first: "רונית", last: stamp, phone });
    } finally {
      await owner.close();
    }
  });
});

/** «כמה עולה לכם להכין» on every product of the demo menu (owner API). */
async function setCost(owner: BrowserContext) {
  const headers = { Authorization: `Bearer ${await tokenOf(owner)}` };
  const res = await owner.request.get("/api/producers/me/products", { headers });
  expect(res.status(), await res.text()).toBe(200);
  const products = (await res.json()) as { id: string }[];
  expect(products.length).toBeGreaterThan(0);
  for (const product of products) {
    const put = await owner.request.put(`/api/producers/me/products/${product.id}`, { headers, data: COST });
    expect(put.status(), await put.text()).toBe(200);
  }
}

/** «לפי תאריך» → «יום», two days ahead: the order is listed on its day. */
async function byDate(page: Page, name: string) {
  await page.getByTestId("orders-mode").getByRole("radio", { name: "לפי תאריך" }).click();
  const calendar = page.getByTestId("orders-calendar");
  await calendar.getByTestId("calendar-view").getByRole("radio", { name: "יום" }).click();
  const next = calendar.getByRole("button", { name: "לתקופה הבאה" });
  await next.click();
  await next.click();
  const day = calendar.getByTestId("calendar-day");
  await expect(day).toHaveAttribute("data-day", israelDayPlus(2), { timeout: 15_000 });
  await expect(day.getByTestId("calendar-order-row").filter({ hasText: name })).toHaveCount(2);
  await page.getByTestId("orders-mode").getByRole("radio", { name: "לפי מצב" }).click();
}

/** «סיכום החודש»: the payments file for the accountant names her and the deposit. */
async function monthFile(page: Page, name: string) {
  const month = page.getByTestId("orders-month");
  await month.getByTestId("orders-month-open").click();
  await expect(month.getByTestId("orders-month-received")).toBeVisible({ timeout: 15_000 });
  const download = page.waitForEvent("download");
  await month.getByTestId("orders-files-payments").click();
  const file = await download;
  const text = await (await file.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString("utf8"));
  const row = text.split(/\r?\n/).find((line) => line.includes(name));
  expect(row, text.slice(0, 400)).toBeTruthy();
  expect(row).toContain("10");
}

/** Settings: the private calendar link; the feed holds the first name, never the rest. */
async function calendarLink(page: Page, owner: BrowserContext, who: { first: string; last: string; phone: string }) {
  await page.locator("#orders-section-tab-settings").click();
  const feed = page.getByTestId("orders-feed");
  await expect(feed).toBeVisible({ timeout: 15_000 });
  // A link left by an earlier run on the same database is replaced.
  const remake = feed.getByTestId("orders-feed-remake");
  await expect(feed.getByTestId("orders-feed-make").or(remake)).toBeVisible();
  if (await remake.isVisible()) {
    await remake.click();
    await page.getByTestId("ask-first-confirm").click();
  } else {
    await feed.getByTestId("orders-feed-make").click();
  }
  await expect(feed.getByTestId("orders-feed-url")).toBeVisible({ timeout: 15_000 });
  const shown = (await feed.getByTestId("orders-feed-url").textContent()) ?? "";
  const path = new URL(shown).pathname;
  expect(path).toMatch(/^\/api\/calendar\/orders\/[\w-]+\.ics$/);
  const res = await owner.request.get(path);
  expect(res.status()).toBe(200);
  const body = (await res.text()).replace(/\r\n /g, "");
  expect(body).toContain(`SUMMARY:${who.first} · `);
  for (const kept of [who.last, who.phone.slice(1)]) expect(body).not.toContain(kept);
  // Off at the end (the card shows only the fresh link until a reload), so
  // the next run starts from «ליצירת קישור ליומן» and the old link is dead.
  const headers = { Authorization: `Bearer ${await tokenOf(owner)}` };
  expect((await owner.request.delete("/api/producers/me/orders-calendar", { headers })).ok()).toBe(true);
  const gone = await owner.request.get(path);
  expect(gone.status()).toBe(404);
}
