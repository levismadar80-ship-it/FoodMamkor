import { expect, type Page, type Locator } from "./_cloudinary-stub";
import { NONE_FIRST, pickDay, israelDayPlus } from "./_delivery-days-shared";

/**
 * Module:   _manual-order (not a spec)
 * Purpose:  The owner's «הוספת הזמנה» on the order-taking demo business
 *           (/order-journey-demo, backend/scripts/seed_order_journey_demo.py),
 *           shared by the specs that need a taken order on the board
 *           (flows/69-manual-order-free-line, 69-order-search, 70-order-card-actions).
 * Does NOT: choose a place or a delivery zone: that business has one pickup
 *           window and no delivery. flows/61 keeps its own steps for that
 *           (`addPickup` / `addDelivery`).
 * History:  MEH-4518 (creation: one copy instead of three).
 */

/** @public flows/69 and 70 (three PRs, any order) */
export const ADD = "/producer/dashboard/orders/new";
/** @public */
export const BOARD = "/producer/dashboard/orders";

/** @public The board's card of one buyer, on whichever tab it sits. */
export function orderCardOf(page: Page, name: string): Locator {
  return page.getByTestId("order-card").filter({ hasText: name });
}

/**
 * @public
 * The open card of one buyer's order in «מחכות לטיפול», the section above the
 * lists. Another order that waits (a repeat of the same spec, a seed row) can
 * hold the open card, and past five the rest are folded, so this opens both.
 */
export async function waitingCardOf(page: Page, name: string): Promise<Locator> {
  const section = page.getByTestId("orders-waiting");
  const card = section.getByTestId("order-card").filter({ hasText: name });
  const row = section.getByTestId("orders-waiting-row").filter({ hasText: name });
  await expect(section).toBeVisible({ timeout: 20_000 });
  const all = section.getByTestId("orders-waiting-all");
  if ((await all.getAttribute("aria-expanded", { timeout: 1000 }).catch(() => null)) === "false") await all.click();
  await expect(card.or(row)).toBeVisible();
  if (await row.isVisible()) await row.click();
  await expect(card).toHaveAttribute("data-status", "pending");
  return card;
}

/** @public On «הוספת הזמנה»: the first menu product, then the sheet. */
export async function openManualSheet(page: Page): Promise<Locator> {
  const add = page.getByTestId("order-add").first();
  await expect(add).toBeVisible({ timeout: 20_000 });
  await add.click();
  await expect(page.getByTestId("order-bar-open")).toBeInViewport();
  await page.getByTestId("order-bar-open").click();
  const sheet = page.getByTestId("order-sheet");
  await expect(sheet).toBeVisible();
  return sheet;
}

/**
 * @public
 * Pickup two days ahead (by date, MEH-4186) at the first time, the buyer's
 * name and phone, sent. Returns the order the server wrote.
 */
export async function sendManualOrder(page: Page, sheet: Locator, who: { name: string; phone: string }) {
  await pickDay(sheet, israelDayPlus(2));
  const slot = sheet.getByTestId("order-sheet-slot").getByRole("radio").first();
  await expect(slot).toContainText(NONE_FIRST);
  await slot.click();
  await sheet.getByTestId("order-sheet-name").fill(who.name);
  await sheet.getByTestId("order-sheet-phone").fill(who.phone);
  const send = sheet.getByTestId("order-sheet-send");
  await expect(send).toBeEnabled({ timeout: 15_000 });
  const created = page.waitForResponse((res) => /\/product-orders\/manual$/.test(new URL(res.url()).pathname) && res.request().method() === "POST");
  await send.click();
  const answer = await created;
  // Name a refused add by its status and detail (flows/61, 04/12).
  expect(answer.status(), await answer.text()).toBe(201);
  await expect(page.getByTestId("manual-order-added")).toBeVisible({ timeout: 20_000 });
  return answer.json();
}

/** @public A whole «הוספת הזמנה» with one menu product. */
export async function addManualOrder(page: Page, who: { name: string; phone: string }) {
  await page.goto(ADD);
  return sendManualOrder(page, await openManualSheet(page), who);
}
