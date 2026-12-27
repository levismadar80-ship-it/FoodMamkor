import { test, expect, type Page } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, NONE, ownerContext } from "./_delivery-days-shared";
import { BOARD, addManualOrder, orderCardOf as cardOf } from "./_manual-order";

/**
 * Spec:     70-order-card-actions
 * Purpose:  What the business does on an order card after taking it on, each
 *           against the real backend: the
 *           private note (MEH-4038), «שולם» and its undo with the «לא שולם»
 *           badge (MEH-3962), «מוכנה לאיסוף» and the history that names it
 *           (MEH-4033), «נמסרה ללקוח» and a cancel to the done tab; the done
 *           tab is read after a reload, with the note and the paid mark.
 *           Every one of them had unit tests only; flows/57 covers «אישור».
 * Touches:  the PR run's own backend: /order-journey-demo and its owner
 *           (backend/scripts/seed_order_journey_demo.py). Each run adds two
 *           orders there (a local DB that lives for one run).
 * Does NOT: cover «להציע שינוי» or «לדחות»: those act on a buyer's pending
 *           order, which needs a WhatsApp code, and the code route allows 5
 *           sends an hour per IP that flows/57 and flows/60 already spend.
 *           Runs in the Chromium phone project only: one owner login.
 */

test.describe("order card actions (MEH-4518)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 150_000 });

  test("note, paid, ready, history, handed and cancel each stick", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, NONE.owner);
    try {
      const board = await owner.newPage();
      const stamp = Date.now().toString(36);
      const kept = `נמסרת ${stamp}`;
      const dropped = `מבוטלת ${stamp}`;
      await addManualOrder(board, { name: kept, phone: "0547654321" });
      await addManualOrder(board, { name: dropped, phone: "0547654321" });

      const confirmed = await openConfirmed(board);
      const card = cardOf(confirmed, kept);
      await expect(card).toHaveAttribute("data-status", "confirmed", { timeout: 20_000 });

      // The private note: none, then written, then still there after a reload.
      const note = `להכין קופסה ${stamp}`;
      await card.getByTestId("order-more-toggle").click();
      await card.getByTestId("owner-note-add").click();
      await card.getByTestId("owner-note-input").fill(note);
      await card.getByTestId("owner-note-save").click();
      await expect(card.getByTestId("owner-note-text")).toContainText(note);

      // Paid: the badge goes, the undo brings it back, paid again.
      await expect(card.getByTestId("order-unpaid-badge")).toHaveCount(1);
      await card.getByTestId("order-pay-toggle").click();
      await card.getByTestId("order-paid-mark").click();
      await expect(card.getByTestId("order-paid")).toBeVisible();
      await expect(card.getByTestId("order-unpaid-badge")).toHaveCount(0);
      await card.getByTestId("order-paid-undo").click();
      await expect(card.getByTestId("order-unpaid-badge")).toHaveCount(1);
      await card.getByTestId("order-paid-mark").click();
      await expect(card.getByTestId("order-paid")).toBeVisible();

      // Ready for pickup: it stays among the confirmed.
      await card.getByTestId("order-action-ready").click();
      await expect(card).toHaveAttribute("data-status", "ready");

      // The history names the step just taken.
      await card.getByTestId("order-more-toggle").click();
      await card.getByTestId("order-history").click();
      await expect(card.getByTestId("order-history-rows")).toContainText("מוכנה לאיסוף", { timeout: 15_000 });

      // Handed over: it leaves the confirmed tab for the done tab.
      await card.getByTestId("order-action-handed").click();
      await submitDialog(board, "order-handed-dialog");
      await expect(card).toHaveCount(0);

      // The second order: cancelled, also to the done tab.
      const other = cardOf(board, dropped);
      await other.getByTestId("order-more-toggle").click();
      await other.getByTestId("order-action-cancel").click();
      await submitDialog(board, "order-cancel-dialog");
      await expect(other).toHaveCount(0);

      // Read back from the server, in the one reload of the test: a board load
      // sends ~15 list reads against the route's 120/minute per IP, which the
      // whole CI run shares (each add above lands on the board too).
      await board.goto(BOARD);
      await board.getByTestId("orders-tab-done").click();
      await expect(cardOf(board, kept)).toHaveAttribute("data-status", "handed", { timeout: 20_000 });
      await expect(cardOf(board, dropped)).toHaveAttribute("data-status", "cancelled");
      // The note and the paid mark came back from the server with it.
      const done = cardOf(board, kept);
      await expect(done.getByTestId("owner-note-text")).toContainText(note);
      await done.getByTestId("order-pay-toggle").click();
      await expect(done.getByTestId("order-paid")).toBeVisible();
      await expect(done.getByTestId("order-unpaid-badge")).toHaveCount(0);
    } finally {
      await owner.close();
    }
  });
});

/** The board, on its confirmed tab. */
async function openConfirmed(page: Page): Promise<Page> {
  await page.goto(BOARD);
  const tab = page.getByTestId("orders-tab-confirmed");
  await expect(tab).toBeVisible({ timeout: 20_000 });
  await tab.click();
  return page;
}

async function submitDialog(page: Page, id: string) {
  const dialog = page.getByTestId(id);
  await expect(dialog).toBeVisible();
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog).toHaveCount(0, { timeout: 15_000 });
}
