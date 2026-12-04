import { randomUUID } from "node:crypto";
import { test, expect } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, ONE, NONE, NONE_FIRST, ONE_POINT,
  openSheet, tomorrowSlotTexts, ownerContext, tokenOf,
} from "./_delivery-days-shared";

/**
 * Spec:     63-delivery-days-small-business
 * Purpose:  The fifth role of MEH-4186: a small business with one place or
 *           none. Sapir 02/12: «שלא יסבך בתי עסק קטנים שאין להם צורך בזה».
 *           No point or zone control, step or label appears for her or for
 *           her buyers: no «מאיפה לאסוף?» in the order sheet, no points in
 *           her hours card, no place line on her order cards, no place
 *           headings on her day sheet. Point and zone controls show only from
 *           two points or zones (flows/60, flows/61 hold that side).
 * Touches:  the PR run's own backend: /order-journey-demo (no pickup point,
 *           seed_order_journey_demo.py) and /delivery-one-point-demo (one
 *           point, seed_delivery_days_demo.py), and their owners.
 * Does NOT: run against staging or a preview (no such business there).
 */

test.describe("delivery days: the small business (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 90_000 });

  test("her buyers: no point question with no point or one", async ({ page }) => {
    for (const [slug, first] of [[NONE.slug, NONE_FIRST], [ONE.slug, ONE_POINT.first]]) {
      const sheet = await openSheet(page, slug);
      // The menu has loaded (its times are on screen) before anything is called absent.
      expect((await tomorrowSlotTexts(sheet)).join(" "), slug).toContain(first);
      await expect(sheet.getByTestId("order-sheet-place")).toHaveCount(0);
      await expect(sheet.getByTestId("order-sheet-city-first")).toHaveCount(0);
    }
  });

  test("her own screens: no points in the hours card, no place on a card or the day sheet", async ({ page, browser }) => {
    await page.goto("/");
    const origin = new URL(page.url()).origin;
    for (const business of [NONE, ONE]) {
      const owner = await ownerContext(browser, origin, business.owner);
      try {
        // One order she took by phone, at her place, on its first time from tomorrow.
        const http = owner.request; // not "api": the API contract audit reads api.get(...) as the app client, without /api
        const headers = { Authorization: `Bearer ${await tokenOf(owner)}` };
        const producer = await (await http.get(`/api/producers/by-slug/${business.slug}`)).json();
        const menu = await (await http.get(`/api/producers/${producer.id}/order-menu`)).json();
        const tomorrow = Date.now() + 24 * 3600 * 1000;
        const slot = menu.slots.find((s: { start: string }) => new Date(s.start).getTime() > tomorrow);
        const name = `לקוחה של עסק קטן ${Date.now()}`;
        const res = await http.post("/api/producers/me/product-orders/manual", {
          headers,
          data: {
            producer_id: producer.id, items: [{ product_id: menu.products[0].id, qty: 1 }], phone: "0501234567",
            idempotency_key: randomUUID(), fulfilment: "pickup", slot_start: slot.start,
            pickup_location_id: slot.location_id ?? undefined, customer_name: name,
          },
        });
        expect(res.status(), await res.text()).toBe(201);

        // One board load (the owner's list route is 120/minute per IP, and the
        // whole run shares one IP). Her hours card is on the page, so a missing
        // points list is a real absence.
        const board = await owner.newPage();
        await board.goto("/producer/dashboard/orders");
        await expect(board.getByTestId("order-windows")).toBeAttached({ timeout: 20_000 });
        await board.getByTestId("orders-tab-confirmed").click();
        const card = board.getByTestId("order-card").filter({ hasText: name });
        await expect(card).toHaveCount(1, { timeout: 20_000 });
        // The board and its places have loaded (her order is on it) before anything is called absent.
        await expect(card.getByTestId("order-place"), business.slug).toHaveCount(0);
        await expect(board.getByTestId("order-windows-points"), business.slug).toHaveCount(0);

        const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date(slot.start));
        await board.goto(`/producer/dashboard/orders/day?d=${day}`);
        const pickups = board.getByTestId("order-day-pickups");
        await expect(pickups).toContainText(name, { timeout: 20_000 });
        await expect(pickups.getByRole("heading", { level: 3 }), business.slug).toHaveCount(0);
      } finally {
        await owner.close();
      }
    }
  });
});
