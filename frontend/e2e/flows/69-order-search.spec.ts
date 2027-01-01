import { test, expect } from "./_cloudinary-stub";
import { LOCAL_BACKEND, NO_LOCAL_BACKEND, NONE, ownerContext } from "./_delivery-days-shared";
import { BOARD, addManualOrder } from "./_manual-order";

/**
 * Spec:     69-order-search
 * Purpose:  The owner finds an order by the customer's name or phone
 *           (MEH-4518): one character does not search and the tabs stay; a
 *           part of a name finds one order, a shared word finds many, the
 *           end of the number and the +972 form find by phone, a name no
 *           order has says so, and clearing the field brings the tabs back.
 *           Unit tests held the query and the field
 *           (tests/test_meh4518_order_search.py, __tests__/OrderSearch.test.jsx);
 *           nothing held the board, the route and the search together.
 *           The field shows from five orders on (MEH-4821), so the board's
 *           answer is padded with three copies; the search is the backend's own.
 * Touches:  the PR run's own backend: /order-journey-demo and its owner
 *           (backend/scripts/seed_order_journey_demo.py). Each run adds two
 *           confirmed orders there (a local DB that lives for one run).
 * Does NOT: run against staging or a preview (no business there takes
 *           orders). Runs in the Chromium phone project only: one owner login.
 */

test.describe("order search (MEH-4518)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project (device and engine), not the page: one owner login per run
  test.skip(({ isMobile, browserName }) => !isMobile || browserName !== "chromium", "the Chromium phone project only");
  test.describe.configure({ timeout: 150_000 });

  test("finds orders by part of a name or the phone, says when none match, and gives the tabs back", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, NONE.owner);
    try {
      const board = await owner.newPage();
      // A word no other run's order carries, shared by both orders.
      const tag = `חיפוש${Date.now().toString(36)}`;
      const shira = { name: `שירה ${tag}`, phone: "0521112233" };
      const dana = { name: `דנה ${tag}`, phone: "0539998877" };
      await addManualOrder(board, shira);
      await addManualOrder(board, dana);

      await board.route(/\/producers\/me\/product-orders\/board(\?|$)/, async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const copies = [1, 2, 3].map((n) => ({ ...body.orders[0], id: `00000000-0000-4000-8000-00000000000${n}` }));
        await route.fulfill({ response, json: { ...body, orders: [...body.orders, ...copies] } });
      });
      await board.goto(BOARD);
      const field = board.getByTestId("orders-search");
      const results = board.getByTestId("orders-search-results");
      const tabs = board.getByTestId("orders-tab-confirmed");
      await expect(tabs).toBeVisible({ timeout: 20_000 });

      // One character: no request at all, past the typing pause (300 ms,
      // lib/order-search.js), and the board's tabs stay.
      const searched = (req: { url(): string }) => /\/product-orders\?.*\bq=/.test(req.url());
      const early = board.waitForRequest(searched, { timeout: 1_500 }).then(() => "sent", () => "none");
      await field.fill("ש");
      expect(await early).toBe("none");
      await expect(tabs).toBeVisible();

      // Many: the shared word finds both, and the tabs give way.
      await field.fill(tag);
      await expect(results.getByTestId("order-card")).toHaveCount(2, { timeout: 15_000 });
      await expect(tabs).toHaveCount(0);

      // One: a part of one name.
      await field.fill(`שירה ${tag}`);
      await expect(results.getByTestId("order-card")).toHaveCount(1, { timeout: 15_000 });
      await expect(results).toContainText(shira.name);

      // The end of the number, and the international form of the whole one.
      await field.fill("998877");
      await expect(results.getByTestId("order-card").filter({ hasText: dana.name })).toHaveCount(1, { timeout: 15_000 });
      await expect(results.getByTestId("order-card").filter({ hasText: shira.name })).toHaveCount(0);
      await field.fill("+972 52-111-2233");
      await expect(results.getByTestId("order-card").filter({ hasText: shira.name })).toHaveCount(1, { timeout: 15_000 });

      // None: the note, not a blank list.
      await field.fill(`אין כזו ${tag}`);
      await expect(board.getByTestId("orders-search-empty")).toBeVisible({ timeout: 15_000 });

      // Cleared: the board as it was.
      await field.fill("");
      await expect(results).toHaveCount(0);
      await expect(tabs).toBeVisible();
    } finally {
      await owner.close();
    }
  });
});
