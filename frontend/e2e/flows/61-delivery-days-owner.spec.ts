import type { BrowserContext } from "@playwright/test";
import { test, expect, type Page } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY, POINT_A, POINT_B, ZONE_CARMEL, ZONE_KRAYOT,
  ownerContext, tokenOf, slotTexts, pickDay, israelDayPlus,
} from "./_delivery-days-shared";

/**
 * Spec:     61-delivery-days-owner
 * Purpose:  The business owner's side of delivery days and pickup points
 *           (MEH-4186): her hours card lists her two points; she adds phone
 *           orders at each point and a delivery to each zone from «הוספת
 *           הזמנה»; every card on the board names its point or zone; the day
 *           sheet splits the day's pickups by point (a heading per point) and
 *           lists the delivery under its zone.
 * Touches:  the PR run's own backend: /delivery-days-demo and its owner
 *           (backend/scripts/seed_delivery_days_demo.py). The seed holds a
 *           pickup at point A and a delivery to «הכרמל»; each run adds the
 *           other two (point B, «הקריות») on their day, so the run spends two
 *           of the add route's 60 an hour per IP, and the burn-in's twenty
 *           runs fit (MEH-4233: four a run went 429 from the 8th).
 * Does NOT: run against staging or a preview (no such business there).
 */

const ADD = "/producer/dashboard/orders/new";
// Every order goes on the seeded orders' calendar day, two Israel days after
// the seed ran (SEEDED_ORDERS_AHEAD). The day sheet names a point only when
// the day has two (OrderDaySheet.jsx), so both pickups must share a day. The
// day is read from the seeded order, never from today's clock: a run that
// crosses midnight still adds on the seed's day, which is a day or two ahead.
const SEEDED = { pickup: "נקודה א מוכנה", delivery: "משלוח כרמל מוכן" };

test.describe("delivery days: the business owner (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 150_000 });

  test("adds orders at two points and a zone; the board and the day sheet keep them apart", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const board = await owner.newPage();
      const seeded = await seededOrders(owner);
      const dayA = seeded.day;
      const stamp = Date.now();
      const names = { a: seeded.pickup, b: `נקודה ב ${stamp}`, carmel: seeded.delivery, krayot: `משלוח קריות ${stamp}` };

      const dayB = await addPickup(board, dayA, 1, POINT_B.first, names.b);
      await addDelivery(board, dayA, ZONE_KRAYOT.city, ZONE_KRAYOT.first, names.krayot);

      // The board: the last add left her on it, so no reload (the owner's
      // list route is 120/minute per IP, and the whole run shares one IP).
      // Her hours card lists both points (a business with one point sees
      // none, flows/63), and each card names its place.
      await expect(board.getByTestId("order-windows-point")).toHaveCount(2, { timeout: 20_000 });
      // MEH-4233: and both zones; «הקריות» opens with the hours of its own
      // (seeded through the API), «הכרמל» uses the shared delivery hours.
      // The hours card is in the «הגדרות» panel and folds once ordering is set
      // up (this business is), so a role query sees its checkboxes only after
      // both are opened.
      const zone = (name: string) => board.getByTestId("order-windows-zone").filter({ hasText: name });
      await expect(board.getByTestId("order-windows-zone")).toHaveCount(2);
      await board.getByTestId("orders-section-tab-settings").click();
      const hours = board.getByTestId("order-windows");
      await hours.locator("summary").click();
      await expect(hours).toHaveAttribute("open", "");
      await expect(zone(ZONE_KRAYOT.name).getByRole("checkbox")).toBeChecked();
      await expect(zone(ZONE_CARMEL.name).getByRole("checkbox")).not.toBeChecked();
      await board.getByTestId("orders-section-tab-orders").click();
      await board.getByTestId("orders-tab-confirmed").click();
      await expect(cardOf(board, names.a).getByTestId("order-place")).toContainText(POINT_A.label, { timeout: 20_000 });
      await expect(cardOf(board, names.b).getByTestId("order-place")).toContainText(POINT_B.label);
      // A delivery at the shared delivery hours still names its city's zone
      // (MEH-4186: before, only a zone with hours of its own was named).
      await expect(cardOf(board, names.carmel).getByTestId("order-place")).toContainText(ZONE_CARMEL.name);
      await expect(cardOf(board, names.krayot).getByTestId("order-place")).toContainText(ZONE_KRAYOT.name);

      // The day sheet: each point's buyer under her point's heading, never the
      // other point's. Both pickups are on the seed's day, so the sheet is
      // opened once (each load spends the list route's per-minute budget).
      expect(dayB).toBe(dayA);
      await board.goto(`/producer/dashboard/orders/day?d=${dayA}`);
      for (const [mine, other, label] of [[names.a, names.b, POINT_A.label], [names.b, names.a, POINT_B.label]]) {
        const group = board.getByTestId("order-day-group").filter({ hasText: mine });
        await expect(group).toHaveCount(1, { timeout: 20_000 });
        await expect(group).toContainText(label);
        await expect(group).not.toContainText(other);
      }
    } finally {
      await owner.close();
    }
  });
});

/**
 * The seed's pickup at point A and delivery to «הכרמל» (one read of the
 * owner's list), and their Israel day. A local DB that outlived a day holds
 * an older pair too: the latest day wins.
 */
async function seededOrders(owner: BrowserContext) {
  const headers = { Authorization: `Bearer ${await tokenOf(owner)}` };
  // The seed's day is at most SEEDED_ORDERS_AHEAD (2) days ahead; a long-lived
  // local DB holds many runs' orders in those days, so every page is read.
  const orders: { customer_name: string; slot_start: string }[] = [];
  const range = `from=${israelDayPlus(0)}&to=${israelDayPlus(3)}`;
  for (let offset = 0; ; offset += 50) {
    const res = await owner.request.get(`/api/producers/me/product-orders?status=confirmed&${range}&newest=true&limit=50&offset=${offset}`, { headers });
    expect(res.status(), await res.text()).toBe(200);
    const page = (await res.json()) as { orders: { customer_name: string; slot_start: string }[]; total: number };
    orders.push(...page.orders);
    if (page.orders.length === 0 || orders.length >= page.total) break;
  }
  const dayOf = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(iso));
  const find = (prefix: string) => orders.find((o) => o.customer_name.startsWith(prefix));
  const pickup = find(SEEDED.pickup);
  const delivery = find(SEEDED.delivery);
  expect(pickup, "the seed's pickup at point A (seed_delivery_days_demo.py)").toBeTruthy();
  expect(delivery, "the seed's delivery to «הכרמל» (seed_delivery_days_demo.py)").toBeTruthy();
  const day = dayOf(pickup!.slot_start);
  expect(dayOf(delivery!.slot_start)).toBe(day);
  return { pickup: pickup!.customer_name, delivery: delivery!.customer_name, day };
}

/** The board's card of one buyer. */
function cardOf(page: Page, name: string) {
  return page.getByTestId("order-card").filter({ hasText: name });
}

/** «הוספת הזמנה»: one product, then the sheet. */
async function openAdd(page: Page) {
  await page.goto(ADD);
  const add = page.getByTestId("order-add").first();
  await expect(add).toBeVisible({ timeout: 20_000 });
  await add.click();
  await page.getByTestId("order-bar-open").click();
  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/** `day` and its first time, which must be `first`. */
async function pickSlot(sheet: ReturnType<Page["getByTestId"]>, day: string, first: string) {
  await pickDay(sheet, day);
  expect((await slotTexts(sheet))[0]).toContain(first);
  await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
}

/** Name, phone, send. Returns the order's Israel day ("YYYY-MM-DD"), read from the order the server wrote. */
async function finish(page: Page, sheet: ReturnType<Page["getByTestId"]>, name: string): Promise<string> {
  await sheet.getByTestId("order-sheet-name").fill(name);
  await sheet.getByTestId("order-sheet-phone").fill("0501234567");
  const send = sheet.getByTestId("order-sheet-send");
  await expect(send).toBeEnabled({ timeout: 15_000 });
  const created = page.waitForResponse((res) => /\/product-orders\/manual$/.test(new URL(res.url()).pathname) && res.request().method() === "POST");
  await send.click();
  const answer = await created;
  // Name a refused add by its status and detail (the retry of 04/12 07:19Z
  // timed out on the «added» notice with no word on why).
  expect(answer.status(), await answer.text()).toBe(201);
  const order = await answer.json();
  await expect(page.getByTestId("manual-order-added")).toBeVisible({ timeout: 20_000 });
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(order.slot_start));
}

async function addPickup(page: Page, day: string, point: number, first: string, name: string): Promise<string> {
  const sheet = await openAdd(page);
  await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "איסוף עצמי" }).click();
  await sheet.getByTestId("order-sheet-place").getByRole("radio").nth(point).click();
  await pickSlot(sheet, day, first);
  return finish(page, sheet, name);
}

async function addDelivery(page: Page, day: string, city: string, first: string, name: string) {
  const sheet = await openAdd(page);
  await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "משלוח" }).click();
  await sheet.getByTestId("order-sheet-city").fill(city);
  await sheet.getByTestId("order-sheet-address").fill("שדרות ירושלים 1");
  // The business may pick any delivery hour (MEH-4207); her zone's is the one asked for.
  await pickDay(sheet, day);
  const zoneSlot = sheet.getByTestId("order-sheet-slot").getByRole("radio").filter({ hasText: first });
  await zoneSlot.first().click();
  await finish(page, sheet, name);
}
