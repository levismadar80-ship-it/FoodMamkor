import { test, expect } from "./_cloudinary-stub";
import { expectSeen } from "./_seen";

/**
 * Spec:     73-search-product-row
 * Purpose:  On /producers?q=, the products that match the query show in a
 *           row above the businesses (GET /search/products), and «הוספה לעגלה»
 *           puts one in that business's saved cart. Against the PR run's own
 *           backend, no stubs: the order-taking demo bakery
 *           (backend/scripts/seed_order_journey_demo.py) has two products
 *           named «… דמו להזמנה».
 *           It also holds a layout bug found while building it (14/12/2026):
 *           the buttons' screen-reader text is absolutely positioned, and
 *           without a positioned scroller it escaped the row's clip, so a
 *           390 phone laid the whole page out at 784 and a tap on a card's
 *           button hit nothing.
 * Does NOT: run against staging or a preview: no business there takes site
 *           orders (same gate as flows/57).
 */

const API = process.env.E2E_API_URL || "";
const LOCAL_BACKEND = /^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(API);
const QUERY = "דמו להזמנה";

test.describe("Search results: product row", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the E2E_API_URL env var (which backend the run has), which the product cannot move
  test.skip(!LOCAL_BACKEND, "needs the PR run's local backend (E2E_API_URL); staging has no business that takes orders");

  test("shows the matching products and adds one to its business's cart", async ({ page }) => {
    await page.goto(`/producers?q=${encodeURIComponent(QUERY)}`);
    const row = page.getByTestId("search-product-row");
    await expectSeen(row, "product row");
    // Other seeds may match «דמו» too; the bakery's two are what is asserted.
    const bakery = row.getByTestId("search-product-card").filter({ hasText: "מאפיית הזמנות דמו" });
    await expect(bakery).toHaveCount(2);

    // The row scrolls sideways inside itself; the page does not get wider.
    const widths = await page.evaluate(() => ({
      inner: window.innerWidth,
      scroll: document.documentElement.scrollWidth,
      viewport: window.visualViewport ? Math.round(window.visualViewport.width) : window.innerWidth,
    }));
    expect(widths.inner).toBe(widths.viewport);
    expect(widths.scroll).toBeLessThanOrEqual(widths.inner + 1);

    const first = bakery.first();
    await first.getByTestId("order-add").click();
    await expect(first.getByTestId("order-qty")).toHaveText("1");
    const saved = await page.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.startsWith("meh_cart_")).map((k) => JSON.parse(localStorage.getItem(k) || "{}").picks),
    );
    expect(saved).toHaveLength(1);
    expect(Object.values(saved[0])).toEqual([1]);
  });

  test("«סינון» orders the products by price, both ways", async ({ page }) => {
    await page.goto(`/producers?q=${encodeURIComponent(QUERY)}`);
    const bakery = page.getByTestId("search-product-card").filter({ hasText: "מאפיית הזמנות דמו" });
    await expect(bakery).toHaveCount(2);
    const filters = page.locator(':is([data-testid="header-filters-button"],[data-testid="header-discovery-filters"]):visible');
    // The demo bakery: a challah at 25 ₪ and cookies at 30 ₪.
    for (const [order, first] of [["מחיר: מהגבוה לנמוך", "עוגיות"], ["מחיר: מהנמוך לגבוה", "חלת"]]) {
      await expect(filters).toBeInViewport();
      await filters.click();
      await page.getByRole("dialog").getByRole("radio", { name: order }).click();
      await page.getByTestId("filter-sheet-apply-footer").getByRole("button").first().click();
      await expect(bakery.first()).toContainText(first);
      // The row starts from its first card again, wherever it stood before.
      await expect(page.getByTestId("search-product-card").first()).toBeInViewport();
    }
  });
});
