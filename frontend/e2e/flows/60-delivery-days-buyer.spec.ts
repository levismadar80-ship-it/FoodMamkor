import { test, expect } from "./_cloudinary-stub";
import {
  LOCAL_BACKEND, NO_LOCAL_BACKEND, MANY, ONE, POINT_A, POINT_B, ONE_POINT, ZONE_CARMEL, ZONE_KRAYOT,
  openSheet, tomorrowSlotTexts, pickDay, israelDayPlus, ownerContext, tokenOf,
} from "./_delivery-days-shared";

/**
 * Spec:     60-delivery-days-buyer
 * Purpose:  The buyer's side of delivery days and pickup points (MEH-4186):
 *           with two points she picks the point before the time, and each
 *           point offers only its own hours; with delivery zones she writes
 *           her city first and sees only her zone's hours; with one point she
 *           is asked nothing new. An order she sends to a point keeps that
 *           point to the end: once the business confirms, her order page
 *           names the point and its street. MEH-4231: the pending page names
 *           the point; one point is named in the sheet; a city it does not
 *           serve lists the served cities and offers pickup.
 *           States: 0 points (flows/63), 1 point, 2 points; the point choice
 *           closed (no point picked, no time shown) and open (picked).
 * Touches:  the PR run's own backend: businesses /delivery-days-demo and
 *           /delivery-one-point-demo (backend/scripts/seed_delivery_days_demo.py),
 *           the OTP test number 0500000093 (scripts/e2e/start-local-backend.sh).
 * Does NOT: run against staging or a preview (no such business there; the
 *           seed refuses any non-local DB), as flows/57.
 */

test.describe("delivery days: the buyer (MEH-4186)", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the run's backend (env), never on the page
  test.skip(!LOCAL_BACKEND, NO_LOCAL_BACKEND);
  test.describe.configure({ timeout: 90_000 });

  test("two points: no time until she picks a point, then only that point's hours", async ({ page }) => {
    const sheet = await openSheet(page, MANY.slug);
    await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "איסוף עצמי" }).click();
    const places = sheet.getByTestId("order-sheet-place").getByRole("radio");
    await expect(places).toHaveCount(2);
    await expect(places.nth(0)).toContainText(POINT_A.label);
    await expect(places.nth(1)).toContainText(POINT_B.label);
    // Closed: nothing is picked for her, so no time is offered yet.
    await expect(sheet.getByTestId("order-sheet-slot")).toHaveCount(0);
    await expect(sheet.getByTestId("order-sheet-send")).toBeDisabled();

    await places.nth(1).click();
    const atB = (await tomorrowSlotTexts(sheet)).join(" ");
    expect(atB).toContain(POINT_B.first);
    expect(atB).not.toContain(POINT_A.first);

    await places.nth(0).click();
    const atA = (await tomorrowSlotTexts(sheet)).join(" ");
    expect(atA).toContain(POINT_A.first);
    expect(atA).not.toContain(POINT_B.first);
  });

  test("delivery zones: her city decides the hours", async ({ page }) => {
    const sheet = await openSheet(page, MANY.slug);
    await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "משלוח" }).click();
    await expect(sheet.getByTestId("order-sheet-city-first")).toBeVisible();
    await expect(sheet.getByTestId("order-sheet-slot")).toHaveCount(0);
    // MEH-4231: the grey hint asks for the city, not «בחרו מועד».
    await expect(sheet.getByTestId("order-sheet-needs-city")).toBeVisible();
    await expect(sheet.getByTestId("order-sheet-send-hint")).toHaveCount(0);

    const city = sheet.getByTestId("order-sheet-city");
    await city.fill(ZONE_KRAYOT.city);
    const krayot = (await tomorrowSlotTexts(sheet)).join(" ");
    expect(krayot).toContain(ZONE_KRAYOT.first);
    expect(krayot).not.toContain(ZONE_CARMEL.first);

    await city.fill(ZONE_CARMEL.city);
    const carmel = (await tomorrowSlotTexts(sheet)).join(" ");
    expect(carmel).toContain(ZONE_CARMEL.first);
    expect(carmel).not.toContain(ZONE_KRAYOT.first);

    // A city the business does not deliver to: told so, and she cannot send.
    await city.fill("אילת");
    await expect(sheet.getByRole("alert").filter({ hasText: "לא עושה משלוחים" })).toBeVisible({ timeout: 15_000 });
    await expect(sheet.getByTestId("order-sheet-send")).toBeDisabled();
    // MEH-4231: the cities it does deliver to, and one tap back to pickup.
    await expect(sheet.getByTestId("order-sheet-served-cities")).toContainText(ZONE_CARMEL.city);
    await expect(sheet.getByTestId("order-sheet-served-cities")).toContainText(ZONE_KRAYOT.city);
    await sheet.getByTestId("order-sheet-to-pickup").click();
    await expect(sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "איסוף עצמי" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet.getByTestId("order-sheet-place")).toBeVisible();
  });

  // MEH-3080: her choice on the list opens the sheet; before, it always opened on the first way.
  for (const [way, filter] of [["משלוח", "has_delivery"], ["איסוף עצמי", "pickup_points"]] as const) {
    test(`«${way}» chosen on the list: the order sheet opens on it`, async ({ page }) => {
      await page.addInitScript(() => window.localStorage.setItem("cookieConsent", "essential"));
      await page.goto(`/producers?${filter}=true`);
      await page.locator(`main a[href$="/${MANY.slug}"]`).first().click();
      await page.waitForURL(new RegExp(`/${MANY.slug}$`));
      await page.getByTestId("order-add").first().click();
      await page.getByTestId("order-bar-open").click();
      const ways = page.getByTestId("order-sheet").getByTestId("order-sheet-fulfilment");
      await expect(ways.getByRole("radio", { name: way })).toHaveAttribute("aria-checked", "true");
    });
  }

  test("one point: no point question, its hours straight away", async ({ page }) => {
    const sheet = await openSheet(page, ONE.slug);
    // The menu has loaded (its times are on screen) before anything is called absent.
    expect((await tomorrowSlotTexts(sheet)).join(" ")).toContain(ONE_POINT.first);
    await expect(sheet.getByTestId("order-sheet-fulfilment")).toHaveCount(0); // pickup only
    await expect(sheet.getByTestId("order-sheet-place")).toHaveCount(0);
    // MEH-4231: no question, but the sheet still says where.
    await expect(sheet.getByTestId("order-sheet-pickup-place")).toContainText(ONE_POINT.label);
  });

  test("an order at a point keeps the point: confirmed, her page names it", async ({ page, browser }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project, not the page: the code route's 5 sends an hour per IP
    test.skip(test.info().project.name !== "mobile", "the Chromium phone project only (code sends per hour)");
    const sheet = await openSheet(page, MANY.slug);
    await sheet.getByTestId("order-sheet-fulfilment").getByRole("radio", { name: "איסוף עצמי" }).click();
    await sheet.getByTestId("order-sheet-place").getByRole("radio").nth(1).click();
    // Two days from today on the Israel clock (a whole day), its first time: POINT_B's.
    await pickDay(sheet, israelDayPlus(2));
    const slot = sheet.getByTestId("order-sheet-slot").getByRole("radio").first();
    await expect(slot).toContainText(POINT_B.first);
    await slot.click();
    const buyer = `קונה בנקודה ${Date.now()}`;
    await sheet.getByTestId("order-sheet-name").fill(buyer);
    await sheet.getByTestId("order-sheet-phone").fill("0500000093");
    await sheet.getByTestId("order-sheet-send-code").click();
    await sheet.getByTestId("order-sheet-code").fill("246810");
    const send = sheet.getByTestId("order-sheet-send");
    await expect(send).toBeEnabled({ timeout: 15_000 });
    await send.click();
    await page.waitForURL(/\/order\/[0-9a-f-]{36}/, { timeout: 20_000 });
    await expect(page.getByTestId("order-status")).toHaveAttribute("data-status", "pending");
    // MEH-4231: while it waits, the line names the point she chose.
    await expect(page.getByTestId("order-requested")).toContainText(POINT_B.label);
    await expect(page.getByTestId("order-requested")).not.toContainText(POINT_A.label);
    const orderId = new URL(page.url()).pathname.split("/").pop();

    // The business confirms it (the owner spec walks the board; here the API).
    const owner = await ownerContext(browser, new URL(page.url()).origin, MANY.owner);
    try {
      const token = await tokenOf(owner);
      const res = await owner.request.post(`/api/producers/me/product-orders/${orderId}/confirm`, {
        headers: { Authorization: `Bearer ${token}` },
        data: {},
      });
      expect(res.status(), await res.text()).toBe(200);
    } finally {
      await owner.close();
    }

    await page.reload();
    const status = page.getByTestId("order-status");
    await expect(status).toHaveAttribute("data-status", "confirmed", { timeout: 15_000 });
    await expect(page.locator("main")).toContainText(POINT_B.street);
    await expect(page.locator("main")).not.toContainText(POINT_A.street);
  });
});
