import { randomUUID } from "node:crypto";
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, MANY, NO_LOCAL_BACKEND, ZONE_CARMEL, israelDayPlus, openSheet, ownerContext, pickDay } from "./_delivery-days-shared";
import { BOARD, orderCardOf, waitingCardOf } from "./_manual-order";
import { CAKE_BUYERS, FARM_BUYERS, buyerFor } from "./_persona-shared";

/**
 * Spec:     98-delivery-order-journey
 * Purpose:  One delivery order from the buyer's form to the driver and back,
 *           on real screens and a real backend, no stubs (Sapir 27/12/2026:
 *           test a whole order, not each change alone). Each step reads what
 *           the previous one did to the OTHER people: the address
 *           she typed is on the owner's card; the confirm is on her page;
 *           the driver's link shows where, who and how much; handed over, her
 *           page says so and the driver's list lets go of it. The second test
 *           cancels after the confirm: the driver must not go out to it.
 *           flows/57 stops at the confirm of a pickup, flows/62 reads seeded
 *           orders; nothing walked a delivery through all three people.
 * Touches:  the PR run's own backend: /delivery-days-demo and its owner
 *           (seed_delivery_days_demo.py), the persona buyers
 *           (seed_persona_demos.py): verified phones, so no WhatsApp code is
 *           spent (5 sends an hour per IP).
 * Does NOT: run against staging or a preview (no such business there), or
 *           read what the WhatsApp and email messages say (backend/tests do).
 *           Runs on a phone only: one owner login. Chromium in every run,
 *           Safari's engine in the nightly job (e2e.yml every-form).
 * History:  MEH-4467 (creation, 27/12/2026).
 */

/**
 * One driver link per list lives at a time, so each test and each repeat has a
 * day of its own: a link another worker replaced would read as "gone". Not the
 * seeded orders' day (+2), whose links flows/62 remakes.
 */
const DAYS = 4; // the day row shows a week at first
const dayOf = (offset: number) => israelDayPlus(3 + ((test.info().repeatEachIndex * 2 + offset) % DAYS));
/** The PR burn-in repeats a changed spec ×10 from one IP, two at a time: past
 *  the second repeat two workers would share a day's link, and 20 orders are
 *  the hour's limit per IP. */
const REPEATS = 2;
const STREET = "הנביאים 3";

test.describe("a delivery order, buyer to driver (MEH-4467)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (the device), not the page: one owner login per run
  test.skip(({ isMobile }) => !isMobile, "the phone projects only");

  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's repeat index (one link a day, 20 orders an hour per IP), not on the page
  test.beforeEach(() => test.skip(test.info().repeatEachIndex >= REPEATS, "a day of its own for two repeats only"));

  test.describe.configure({ timeout: 180_000 });

  test("ordered, confirmed, delivered: each side sees what the other did", async ({ page, browser }) => {
    const day = dayOf(0);
    const { buyer, name, phone, total, close } = await order(page, browser, FARM_BUYERS, day);
    const owner = await ownerContext(browser, new URL(buyer.url()).origin, MANY.owner);
    try {
      const board = await owner.newPage();
      const card = await confirm(board, name);
      await expectStatus(buyer, "confirmed");

      const driver = await driverList(await owner.newPage(), page, name, day);
      const stop = driver.getByTestId("handover-row").filter({ hasText: name });
      await expect(stop.getByTestId("handover-address")).toContainText(STREET);
      await expect(stop.getByTestId("handover-call")).toHaveAttribute("href", `tel:+972${phone.slice(1)}`);
      await expect(stop.getByTestId("handover-collect")).toContainText(total);

      await card.getByTestId("order-action-handed").click();
      const dialog = board.getByTestId("order-handed-dialog");
      await dialog.locator('button[type="submit"]').click();
      await expect(dialog).toHaveCount(0, { timeout: 15_000 });

      await expectStatus(buyer, "handed");
      await expect(buyer.getByTestId("order-cancel")).toHaveCount(0);
      await expectOffDriverList(page, name);
    } finally {
      await owner.close();
      await close();
    }
  });

  test("cancelled after the confirm: it leaves the driver's list and the owner's open orders", async ({ page, browser }) => {
    const day = dayOf(1);
    const { buyer, name, close } = await order(page, browser, CAKE_BUYERS, day);
    const owner = await ownerContext(browser, new URL(buyer.url()).origin, MANY.owner);
    try {
      const board = await owner.newPage();
      await confirm(board, name);
      await expectStatus(buyer, "confirmed");
      await driverList(await owner.newPage(), page, name, day);

      await buyer.getByTestId("order-cancel").click();
      await buyer.getByTestId("order-cancel-confirm").click();
      await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", "cancelled", { timeout: 15_000 });

      await expectOffDriverList(page, name);
      await board.goto(BOARD);
      await board.getByTestId("orders-tab-done").click();
      await expect(orderCardOf(board, name)).toHaveAttribute("data-status", "cancelled", { timeout: 20_000 });
    } finally {
      await owner.close();
      await close();
    }
  });
});

/** She fills the form on the business page and sends; her page then waits for the business. */
async function order(page: Page, browser: Browser, first: number, day: string) {
  await page.goto("/");
  const seeded = await buyerFor(browser, new URL(page.url()).origin, first);
  const buyer = await seeded.context.newPage();
  const name = `משלוח ${randomUUID().slice(0, 8)}`;
  const sheet = await openSheet(buyer, MANY.slug);
  await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "משלוח" }).click();
  await sheet.getByTestId("order-sheet-city").fill(ZONE_CARMEL.city);
  await sheet.getByTestId("order-sheet-address").fill(STREET);
  await pickDay(sheet, day);
  await sheet.getByTestId("order-sheet-slot").getByRole("radio").first().click();
  await sheet.getByTestId("order-sheet-name").fill(name);
  await expect(sheet.getByTestId("order-sheet-phone")).toHaveValue(seeded.phone);
  const send = sheet.getByTestId("order-sheet-send");
  await expect(send).toBeEnabled({ timeout: 15_000 });
  const total = ((await sheet.getByTestId("order-sheet-total").textContent()) ?? "").match(/[\d.,]+/)?.[0] ?? "no total in the form";
  await send.click();
  await buyer.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
  await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", "pending");
  return { buyer, name, phone: seeded.phone, total, close: () => seeded.context.close() };
}

/** The owner reads the address on the waiting card and confirms; returns the confirmed card. */
async function confirm(board: Page, name: string) {
  await board.goto(BOARD);
  const waiting = await waitingCardOf(board, name);
  await expect(waiting.getByTestId("order-address")).toContainText(STREET);
  await waiting.getByTestId("order-action-confirm").click();
  await expect(waiting).toHaveCount(0, { timeout: 15_000 });
  const card = orderCardOf(board, name);
  await board.getByTestId("orders-tab-confirmed").click();
  await expect(card).toHaveAttribute("data-status", "confirmed", { timeout: 15_000 });
  return card;
}

/** What her page says after a reload (it also refreshes itself, every 30 s). */
async function expectStatus(buyer: Page, status: string) {
  await buyer.reload();
  await expect(buyer.getByTestId("order-status")).toHaveAttribute("data-status", status, { timeout: 15_000 });
}

/**
 * The owner makes the link of the list that holds this order, and the driver
 * (`page`, never signed in) opens it. One link per list lives at a time, so a
 * link another worker replaced before it was opened is made again.
 */
async function driverList(sheet: Page, page: Page, name: string, day: string) {
  // Straight to her zone's list: a day with one list only does not offer the
  // link on the whole day's sheet (reported 27/12/2026).
  await sheet.goto(`/producer/dashboard/orders/day?d=${day}&zone=${encodeURIComponent(ZONE_CARMEL.name)}`);
  await expect(sheet.getByTestId("order-day-deliveries")).toContainText(name, { timeout: 20_000 });
  const make = sheet.getByTestId("handover-link-make").or(sheet.getByTestId("handover-link-remake"));
  await expect(async () => {
    await sheet.reload();
    await make.click({ timeout: 15_000 });
    const sure = sheet.getByTestId("ask-first-confirm");
    await expect(sure.or(sheet.getByTestId("handover-link-url"))).toBeVisible({ timeout: 10_000 });
    if (await sure.isVisible()) await sure.click();
    const url = (await sheet.getByTestId("handover-link-url").textContent({ timeout: 10_000 })) ?? "";
    // Another path first: two links differ only after `#`, which alone does not reload the page.
    await page.goto("/about");
    await page.goto(`/order/handover${new URL(url).hash}`);
    await expect(page.getByTestId("handover-row").filter({ hasText: name })).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 60_000 });
  return page.getByTestId("handover-list");
}

/** The driver refreshes the open list: still open, and the order is gone from it. */
async function expectOffDriverList(page: Page, name: string) {
  await page.getByTestId("handover-refresh").click();
  await expect(page.getByTestId("handover-row").filter({ hasText: name })).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId("handover-list")).toBeVisible(); // a dead link has no rows either
}
