import { test, expect, type Page } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY, POINT_A, POINT_B, ZONE_CARMEL, ZONE_KRAYOT,
  ownerContext, slotTexts, pickDay, israelDayPlus,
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
 *           (backend/scripts/seed_delivery_days_demo.py). Each run adds four
 *           confirmed orders there (a local DB that lives for one run).
 * Does NOT: run against staging or a preview (no such business there).
 */

const ADD = "/producer/dashboard/orders/new";
// Every order goes on one calendar day, two days from today (Israel). The
// day sheet names a point only when the day has two (OrderDaySheet.jsx), so
// both pickups must share a day. "The third day offered" did not: it counts
// from today only while today still has a slot at that place, so at 09:00 IL
// point A (08:00–11:00) started tomorrow and point B (16:00) today, and the
// two orders landed a day apart. Two days ahead is always a whole day.
const ORDER_DAY = () => israelDayPlus(2);

test.describe("delivery days: the business owner (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 150_000 });

  test("adds orders at two points and a zone; the board and the day sheet keep them apart", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const board = await owner.newPage();
      const stamp = Date.now();
      const names = { a: `נקודה א ${stamp}`, b: `נקודה ב ${stamp}`, carmel: `משלוח כרמל ${stamp}`, krayot: `משלוח קריות ${stamp}` };

      const dayA = await addPickup(board, 0, POINT_A.first, names.a);
      const dayB = await addPickup(board, 1, POINT_B.first, names.b);
      await addDelivery(board, ZONE_CARMEL.city, ZONE_CARMEL.first, names.carmel);
      await addDelivery(board, ZONE_KRAYOT.city, ZONE_KRAYOT.first, names.krayot);

      // The board (one load: the owner's list route is 120/minute per IP, and
      // the whole run shares one IP): her hours card lists both points (a
      // business with one point sees none, flows/63), and each card names its place.
      await board.goto("/producer/dashboard/orders");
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
      // other point's (the two days can differ, so each is opened by its own).
      for (const [day, mine, other, label] of [[dayA, names.a, names.b, POINT_A.label], [dayB, names.b, names.a, POINT_B.label]]) {
        await board.goto(`/producer/dashboard/orders/day?d=${day}`);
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

/** ORDER_DAY and its first time, which must be `first`. */
async function pickSlot(sheet: ReturnType<Page["getByTestId"]>, first: string) {
  await pickDay(sheet, ORDER_DAY());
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

async function addPickup(page: Page, point: number, first: string, name: string): Promise<string> {
  const sheet = await openAdd(page);
  await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "איסוף עצמי" }).click();
  await sheet.getByTestId("order-sheet-place").getByRole("radio").nth(point).click();
  await pickSlot(sheet, first);
  return finish(page, sheet, name);
}

async function addDelivery(page: Page, city: string, first: string, name: string) {
  const sheet = await openAdd(page);
  await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "משלוח" }).click();
  await sheet.getByTestId("order-sheet-city").fill(city);
  await sheet.getByTestId("order-sheet-address").fill("שדרות ירושלים 1");
  // The business may pick any delivery hour (MEH-4207); her zone's is the one asked for.
  await pickDay(sheet, ORDER_DAY());
  const zoneSlot = sheet.getByTestId("order-sheet-slot").getByRole("radio").filter({ hasText: first });
  await zoneSlot.first().click();
  await finish(page, sheet, name);
}
