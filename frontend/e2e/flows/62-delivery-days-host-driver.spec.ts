import { test, expect } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY, POINT_A, POINT_B, ZONE_CARMEL, ZONE_KRAYOT,
  ownerContext, seededOrders, SEEDED_PRODUCT,
} from "./_delivery-days-shared";

/**
 * Spec:     62-delivery-days-host-driver
 * Purpose:  The pickup host's and the driver's side of delivery days
 *           (MEH-4186). Each gets the business's day sheet, printed or shown,
 *           or a link to her own list that opens without an account
 *           (MEH-4232). The host needs her point's list apart from the other
 *           point's: who comes, when, what to hand over, how much to collect.
 *           The driver needs each delivery's address with Waze, the buyer's
 *           phone to call, what to hand over and how much to collect.
 * Touches:  the PR run's own backend: /delivery-days-demo and its owner. The
 *           four orders, one per place, are the seed's
 *           (backend/scripts/seed_delivery_days_demo.py, `seededOrders`); the
 *           spec adds none, so its burn-in spends nothing of the add route's
 *           60 an hour per IP (MEH-4233). flows/61 walks «הוספת הזמנה».
 * Does NOT: run against staging or a preview (no such business there).
 */

test.describe("delivery days: the pickup host and the driver (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 90_000 });

  test("the day sheet: one list per point, and a delivery with where, who and how much", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const seeded = await seededOrders(owner);
      const day = seeded.day;
      const who = { a: seeded.pickupA, b: seeded.pickupB, home: seeded.delivery, krayot: seeded.krayot };

      const sheet = await owner.newPage();
      await sheet.goto(`/producer/dashboard/orders/day?d=${day}`);

      // The host of point B: her own group, headed by her point, without A's buyer.
      const groupB = sheet.getByTestId("order-day-pickups").getByTestId("order-day-group").filter({ hasText: who.b });
      await expect(groupB).toHaveCount(1, { timeout: 20_000 });
      await expect(groupB.getByRole("heading")).toContainText(POINT_B.label);
      await expect(groupB).not.toContainText(who.a);
      const rowB = groupB.getByTestId("order-day-row").filter({ hasText: who.b });
      await expect(rowB).toContainText(SEEDED_PRODUCT);
      await expect(rowB.getByTestId("order-day-to-pay")).toBeVisible();

      // The driver: each zone's deliveries apart, each with address, Waze, call and the sum.
      const deliveries = sheet.getByTestId("order-day-deliveries");
      const carmel = deliveries.getByTestId("order-day-group").filter({ hasText: who.home });
      await expect(carmel.getByRole("heading")).toContainText(ZONE_CARMEL.name);
      await expect(carmel).not.toContainText(who.krayot);
      const home = carmel.getByTestId("order-day-row").filter({ hasText: who.home });
      await expect(home.getByTestId("order-day-address")).toContainText("הנביאים 3");
      await home.getByTestId("order-day-nav").click();
      const orderNav = sheet.getByTestId("order-day-nav-window");
      await expect(orderNav.getByRole("link").first()).toHaveAttribute("href", /waze\.com/);
      await orderNav.getByRole("button", { name: "סגירה" }).click();
      await expect(home.getByTestId("order-day-call")).toHaveAttribute("href", /^tel:\+972501234567$/);
      await expect(home.getByTestId("order-day-to-pay")).toBeVisible();
    } finally {
      await owner.close();
    }
  });

  test("a point's own list (?point=) holds nothing of the other point or the zones (MEH-4232)", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const seeded = await seededOrders(owner);
      const sheet = await owner.newPage();
      await sheet.goto(`/producer/dashboard/orders/day?d=${seeded.day}`);

      // The link is on point B's group; it opens the same day filtered to B.
      const groupB = sheet.getByTestId("order-day-pickups").getByTestId("order-day-group").filter({ hasText: seeded.pickupB });
      await expect(groupB).toHaveCount(1, { timeout: 20_000 });
      await expect(groupB.getByRole("heading")).toContainText(POINT_B.label);
      const pointRows = groupB.getByTestId("order-day-row");
      await expect(pointRows.filter({ hasText: seeded.pickupB })).toHaveCount(1);
      // The selected group already includes the ready fixture and may include
      // other orders at this same point. Compare its exact rows, not a count.
      const expectedRows = await pointRows.allTextContents();
      const onlyPoint = groupB.getByTestId("order-day-only-link");
      const expectedPoint = new URL((await onlyPoint.getAttribute("href")) ?? "", sheet.url()).searchParams.get("point");
      expect(expectedPoint).toContain(POINT_B.label);
      await onlyPoint.click();
      await expect(sheet).toHaveURL((url) =>
        url.searchParams.get("d") === seeded.day &&
        url.searchParams.get("point") === expectedPoint &&
        !url.searchParams.has("zone"),
      );

      const page2 = sheet.getByTestId("order-day-page");
      const rows = page2.getByTestId("order-day-row");
      await expect(rows).toHaveText(expectedRows, { timeout: 20_000 });
      await expect(page2.getByTestId("order-day-group")).toHaveCount(1);
      // Every seeded buyer shares one phone, so the names carry the check.
      for (const other of [seeded.pickupA, seeded.delivery, seeded.krayot]) {
        await expect(page2).not.toContainText(other);
      }
      await expect(sheet.getByTestId("order-day-deliveries")).toHaveCount(0);
      await expect(sheet.getByTestId("order-day-show-all")).toBeVisible();

      await sheet.emulateMedia({ media: "print" });
      await expect(rows).toHaveText(expectedRows);
      await expect(rows.filter({ visible: true })).toHaveText(expectedRows);
      await expect(page2.getByTestId("order-day-group")).toHaveCount(1);
      await expect(sheet.getByTestId("order-day-deliveries")).toHaveCount(0);
      await expect(sheet.getByTestId("order-day-show-all")).toBeHidden();
      await expect(sheet.getByTestId("order-day-print")).toBeHidden();
    } finally {
      await owner.close();
    }
  });

  test("the link to one list opens with no account and shows only what the holder needs (MEH-4232)", async ({ page, browser }) => {
    await page.goto("/");
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const seeded = await seededOrders(owner);
      const sheet = await owner.newPage();
      // `page` holds the link: a phone that never signed in to the business.
      const send = async (side: "pickups" | "deliveries", who: string) => {
        await sheet.goto(`/producer/dashboard/orders/day?d=${seeded.day}`);
        const group = sheet.getByTestId(`order-day-${side}`).getByTestId("order-day-group").filter({ hasText: who });
        await group.getByTestId("order-day-only-link").click({ timeout: 20_000 });
        await expect(sheet).toHaveURL(/[?&](point|zone)=/); // a reload before this lands reloads the whole day
        const make = sheet.getByTestId("handover-link-make").or(sheet.getByTestId("handover-link-remake"));
        // One link per list lives at a time, and the other worker makes one for
        // the same list: a link it replaced before it was opened is made again.
        await expect(async () => {
          await sheet.reload();
          await make.click({ timeout: 15_000 });
          // Replacing a link that is still live is asked about first.
          const sure = sheet.getByTestId("ask-first-confirm");
          await expect(sure.or(sheet.getByTestId("handover-link-url"))).toBeVisible({ timeout: 10_000 });
          if (await sure.isVisible()) await sure.click();
          const url = (await sheet.getByTestId("handover-link-url").textContent({ timeout: 10_000 })) ?? "";
          expect(url).toMatch(/\/he\/order\/handover#t=[\w-]{43}$/);
          // Another path first: two links differ only after `#`, which alone does not reload the page.
          await page.goto("/about");
          await page.goto(`/order/handover${new URL(url).hash}`);
          await expect(page.getByTestId("handover-list")).toBeVisible({ timeout: 10_000 });
        }).toPass({ timeout: 60_000 });
        return page.getByTestId("handover-list");
      };

      // The host of point B: her buyers' first names, no phone, no other place.
      const host = await send("pickups", seeded.pickupB);
      await expect(host).toContainText(POINT_B.label);
      // Her row, not the whole list: flows/60 has a buyer order from the same
      // point on the same day, and that buyer did get a code.
      const seededRow = host.getByTestId("handover-row").filter({ has: page.getByText(seeded.pickupB.split(" ")[0], { exact: true }) });
      await expect(seededRow.first()).toContainText(SEEDED_PRODUCT);
      // The seeded orders were typed in by the business: their buyers got no code, so none is asked for.
      await expect(seededRow.getByTestId("handover-code")).toHaveCount(0);
      await expect(host.getByTestId("handover-call")).toHaveCount(0);
      await expect(host).not.toContainText(seeded.pickupB); // the full name: she gets the first word only
      await expect(host).not.toContainText(ZONE_CARMEL.name);

      // The driver of one zone: who, where and a number to call; the other zone's buyer is not there.
      const driver = await send("deliveries", seeded.delivery);
      const stop = driver.getByTestId("handover-row").filter({ hasText: seeded.delivery });
      await expect(stop.getByTestId("handover-address")).toContainText("הנביאים 3");
      await stop.getByTestId("handover-nav").click();
      const stopNav = page.getByTestId("handover-nav-window");
      await expect(stopNav.getByRole("link").first()).toHaveAttribute("href", /waze\.com/);
      await stopNav.getByRole("button", { name: "סגירה" }).click();
      await expect(stop.getByTestId("handover-call")).toHaveAttribute("href", /^tel:\+972501234567$/);
      await expect(driver).not.toContainText(seeded.krayot);

      // Stopped by the owner: the open page says so on the next refresh.
      await sheet.getByTestId("handover-link-stop").click();
      await sheet.getByTestId("ask-first-confirm").click();
      await expect(sheet.getByTestId("handover-link-make")).toBeVisible();
      await driver.getByTestId("handover-refresh").click();
      await expect(page.getByTestId("handover-dead")).toBeVisible();
      await expect(page.getByTestId("handover-row")).toHaveCount(0);
    } finally {
      await owner.close();
    }
  });
});
