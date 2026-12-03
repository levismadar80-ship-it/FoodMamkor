import { randomUUID } from "node:crypto";
import { test, expect } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY, POINT_A, POINT_B, ZONE_CARMEL, ZONE_KRAYOT,
  ownerContext, tokenOf,
} from "./_delivery-days-shared";

/**
 * Spec:     62-delivery-days-host-driver
 * Purpose:  The pickup host's and the driver's side of delivery days
 *           (MEH-4186). Neither has a screen of her own yet (a later stage);
 *           what each gets today is the business's day sheet, printed or
 *           shown. The host needs her point's list apart from the other
 *           point's: who comes, when, what to hand over, how much to collect.
 *           The driver needs each delivery's address with Waze, the buyer's
 *           phone to call, what to hand over and how much to collect.
 * Touches:  the PR run's own backend: /delivery-days-demo and its owner. The
 *           orders are added through the business's own route (as «הוספת
 *           הזמנה» does; flows/61 walks that screen), one per place.
 * Does NOT: run against staging or a preview (no such business there).
 */

const ISRAEL_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" });

test.describe("delivery days: the pickup host and the driver (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 90_000 });

  test("the day sheet: one list per point, and a delivery with where, who and how much", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const http = owner.request; // not "api": the API contract audit reads api.get(...) as the app client, without /api
      const headers = { Authorization: `Bearer ${await tokenOf(owner)}` };
      const producer = await (await http.get(`/api/producers/by-slug/${MANY.slug}`)).json();
      const menu = await (await http.get(`/api/producers/${producer.id}/order-menu`)).json();
      const points = new Map(menu.pickup_points.map((p: { id: string; label: string }) => [p.label, p.id]));
      const product = menu.products[0];
      // Tomorrow on the Israel clock, so every place has its hours ahead.
      const day = ISRAEL_DAY.format(new Date(Date.now() + 24 * 3600 * 1000));
      const firstOn = (pred: (s: { start: string; fulfilment: string; location_id: string | null; zone_name: string | null }) => boolean) =>
        menu.slots.find((s: { start: string }) => ISRAEL_DAY.format(new Date(s.start)) === day && pred(s as never));
      const stamp = Date.now();
      const who = { a: `אוספת א ${stamp}`, b: `אוספת ב ${stamp}`, home: `מקבלת משלוח ${stamp}`, krayot: `משלוח קריות ${stamp}` };

      const add = async (body: Record<string, unknown>) => {
        const res = await http.post("/api/producers/me/product-orders/manual", {
          headers,
          data: { producer_id: producer.id, items: [{ product_id: product.id, qty: 2 }], phone: "0501234567", idempotency_key: randomUUID(), ...body },
        });
        expect(res.status(), await res.text()).toBe(201);
      };
      const atA = firstOn((s) => s.location_id === points.get(POINT_A.label));
      const atB = firstOn((s) => s.location_id === points.get(POINT_B.label));
      const shared = firstOn((s) => s.fulfilment === "delivery" && !s.zone_name);
      const krayot = firstOn((s) => s.zone_name === ZONE_KRAYOT.name);
      await add({ fulfilment: "pickup", slot_start: atA.start, pickup_location_id: atA.location_id, customer_name: who.a });
      await add({ fulfilment: "pickup", slot_start: atB.start, pickup_location_id: atB.location_id, customer_name: who.b });
      await add({ fulfilment: "delivery", slot_start: shared.start, customer_name: who.home, delivery_city: ZONE_CARMEL.city, delivery_address: "הנביאים 3" });
      await add({ fulfilment: "delivery", slot_start: krayot.start, delivery_zone_name: ZONE_KRAYOT.name, customer_name: who.krayot, delivery_city: ZONE_KRAYOT.city, delivery_address: "העצמאות 7" });

      const sheet = await owner.newPage();
      await sheet.goto(`/producer/dashboard/orders/day?d=${day}`);

      // The host of point B: her own group, headed by her point, without A's buyer.
      const groupB = sheet.getByTestId("order-day-pickups").getByTestId("order-day-group").filter({ hasText: who.b });
      await expect(groupB).toHaveCount(1, { timeout: 20_000 });
      await expect(groupB.getByRole("heading")).toContainText(POINT_B.label);
      await expect(groupB).not.toContainText(who.a);
      const rowB = groupB.getByTestId("order-day-row").filter({ hasText: who.b });
      await expect(rowB).toContainText(product.name);
      await expect(rowB.getByTestId("order-day-to-pay")).toBeVisible();

      // The driver: each zone's deliveries apart, each with address, Waze, call and the sum.
      const deliveries = sheet.getByTestId("order-day-deliveries");
      const carmel = deliveries.getByTestId("order-day-group").filter({ hasText: who.home });
      await expect(carmel.getByRole("heading")).toContainText(ZONE_CARMEL.name);
      await expect(carmel).not.toContainText(who.krayot);
      const home = carmel.getByTestId("order-day-row").filter({ hasText: who.home });
      await expect(home.getByTestId("order-day-address")).toContainText("הנביאים 3");
      await expect(home.getByTestId("order-day-nav").locator("a").first()).toHaveAttribute("href", /waze\.com/);
      await expect(home.getByTestId("order-day-call")).toHaveAttribute("href", /^tel:\+972501234567$/);
      await expect(home.getByTestId("order-day-to-pay")).toBeVisible();
    } finally {
      await owner.close();
    }
  });
});
