import { test, expect, type Page, type Route } from "./_cloudinary-stub";
import { pickCity } from "./_pick-city";
import { checkSettled } from "./_check-settled";

/**
 * Spec:     68-register-market-stand
 * Purpose:  MEH-4423 (business type T9): «דוכן בשוק» on registration DETAILS.
 *           A business that sells only at a market stand ticks the third box,
 *           names the market and picks its town; the POST body carries
 *           sells_at_markets and the stand rows. Modelled on
 *           flows/38-register-delivery-axis (same stubs, same helpers).
 * Touches:  /register/producer, rendered. GET /categories, GET /api/cities and
 *           POST /auth/register/producer are route-mocked (captured, never
 *           reached) — flows/18 rationale (MEH-1502: no real businesses on a
 *           shared target). The category is taken by the slug the stub serves.
 * Does NOT: assert Hebrew copy (every locator is a data-testid), nor the
 *           server's 422 for an unknown town (pytest
 *           test_a_stand_in_an_unknown_town_is_422_and_writes_nothing).
 * History:  MEH-4423 (creation); MEH-4467 («נמכר דרך חנויות אחרות», stores-only).
 *
 * ── STATES ──────────────────────────────────────────────────────────────────
 *   box   : closed (no rows) / open (one empty row)
 *   rows  : 0 filled (blocked) / 1 half-filled (blocked, row marked) / 1 / many
 *   body  : stand-only → no place, no delivery, sells_at_markets, the stands
 */

const REGISTER_POST = "**/auth/register/producer";
const DAIRY = { id: 1, name: "חלב וגבינות", slug: "dairy" };

async function mockBackend(page: Page, capture: { body: unknown }): Promise<void> {
  await page.route("**/categories", (route: Route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([DAIRY]) }),
  );
  // Every town typed below resolves to itself: one deterministic list.
  await page.route("**/api/cities*", (route: Route) => {
    const q = new URL(route.request().url()).searchParams.get("q") || "";
    const towns = ["חיפה", "תל אביב"].filter((town) => !q || town.startsWith(q));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(towns) });
  });
  await page.route(REGISTER_POST, (route: Route) => {
    if (route.request().method() !== "POST") return route.continue();
    capture.body = route.request().postDataJSON();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ whatsapp_sent: true }) });
  });
}

async function reachDetails(page: Page): Promise<void> {
  await page.goto("/register/producer?way=form");
  await expect(page.getByTestId("register-frame-account")).toBeVisible();
  await page.getByTestId("register-account-name").fill("טסט בדיקה");
  await page.getByTestId("register-account-email").fill(`stand+${Date.now()}@mehamakor.online`);
  await page.getByTestId("register-account-password").fill("Abcdefgh1234");
  await page.getByTestId("register-account-next").click();
  await expect(page.getByTestId("register-frame-details")).toBeVisible();
  await page.getByTestId("register-details-name").fill("גבינות השוק");
  // MEH-4653: a phone of its own. The shared 0501234567 is registered by
  // other specs, so «כבר יש עמוד לעסק הזה» opened here only because of their
  // leftover rows, and its late arrival moved the footer (CLS 0.108). Whether
  // that notice keeps its place is spec 38's subject, not this one's.
  await page.getByTestId("register-details-phone").fill(`054${String(Date.now()).slice(-7)}`);
  await pickCity(page.getByTestId("register-details-city"), "חיפה");
  await expect(page.getByTestId("register-fulfilment")).toBeVisible();
}

async function fillStand(page: Page, i: number, label: string, town: string): Promise<void> {
  await page.getByTestId(`register-market-stand-label-${i}`).fill(label);
  await pickCity(page.getByTestId(`register-market-stand-city-field-${i}`), town);
}

/** «הבא» must NOT reach CATEGORY: a bounded wait that is required to time out. */
async function expectBlocked(page: Page): Promise<void> {
  await page.getByTestId("register-details-next").click();
  await expect(page.getByTestId("register-fulfilment-error")).toBeVisible();
  const advanced = await page
    .getByTestId("register-frame-category")
    .waitFor({ state: "visible", timeout: 2_000 })
    .then(() => true)
    .catch(() => false);
  expect(advanced, "the stand gate must block DETAILS → CATEGORY").toBe(false);
}

async function advanceAndSubmit(page: Page): Promise<void> {
  await page.getByTestId("register-details-next").click();
  await expect(page.getByTestId("register-frame-category")).toBeVisible();
  await page.getByTestId(`category-chip-${DAIRY.id}`).click();
  for (const cb of await page.getByTestId("register-frame-category").getByRole("checkbox").all()) {
    await cb.check();
  }
  await page.getByTestId("register-category-submit").click();
  await expect(page.getByTestId("register-frame-confirm")).toBeVisible({ timeout: 10_000 });
}

test.describe("MEH-4423 — «דוכן בשוק» on DETAILS", () => {
  test("closed by default; ticking opens one empty stand row", async ({ page }) => {
    await mockBackend(page, { body: null });
    await reachDetails(page);
    await expect(page.getByTestId("register-fulfilment-market")).not.toBeChecked();
    await expect(page.getByTestId("register-market-stands")).toHaveCount(0);
    await checkSettled(page.getByTestId("register-fulfilment-market"));
    await expect(page.getByTestId("register-market-stand-label-0")).toBeVisible();
    await expect(page.getByTestId("register-market-stand-label-1")).toHaveCount(0);
  });

  test("no stand, then a half-filled one: «הבא» is blocked and the row is marked", async ({ page }) => {
    await mockBackend(page, { body: null });
    await reachDetails(page);
    await checkSettled(page.getByTestId("register-fulfilment-market"));
    await expectBlocked(page);
    await page.getByTestId("register-market-stand-label-0").fill("שוק");
    await expectBlocked(page);
    // The name is fine; only the missing town is marked.
    await expect(page.getByTestId("register-market-stand-label-0")).not.toHaveAttribute("aria-invalid");
    const town = page.locator("#register-market-stand-city-0");
    await expect(town).toHaveAttribute("aria-invalid", "true");
    await expect(town).toHaveAttribute("aria-describedby", "register-fulfilment-error");
  });

  test("stand-only with two markets reaches the POST body", async ({ page }) => {
    const capture = { body: null as unknown };
    await mockBackend(page, capture);
    await reachDetails(page);
    await checkSettled(page.getByTestId("register-fulfilment-market"));
    await fillStand(page, 0, "שוק האיכרים", "חיפה");
    await page.getByTestId("register-market-stand-hours-0").fill("שישי 8:00–13:00");
    await page.getByTestId("register-market-stand-add").click();
    await fillStand(page, 1, "שוק הנמל", "תל אביב-יפו");
    await advanceAndSubmit(page);
    const body = capture.body as Record<string, unknown>;
    expect(body, "the register POST must have been captured").not.toBeNull();
    expect(body.has_physical_location).toBe(false);
    expect(body.offers_delivery).toBe(false);
    expect(body.sells_at_markets).toBe(true);
    expect(body.market_stands).toEqual([
      { label: "שוק האיכרים", city: "חיפה", opening_hours: "שישי 8:00–13:00" },
      { label: "שוק הנמל", city: "תל אביב-יפו", opening_hours: null },
    ]);
  });
});

test.describe("MEH-4467 — «נמכר דרך חנויות אחרות» on DETAILS", () => {
  test("a business sold only by other stores: blocked without a name, then sent", async ({ page }) => {
    const capture = { body: null as unknown };
    await mockBackend(page, capture);
    await reachDetails(page);
    const names = page.getByTestId("register-partner-stores-names");
    await expect(names).toHaveCount(0);
    await checkSettled(page.getByTestId("register-partner-stores-toggle"));
    // The message stands at the names field, which takes the focus.
    await page.getByTestId("register-details-next").click();
    await expect(names).toHaveAttribute("aria-invalid", "true");
    await expect(names).toBeFocused();
    await expect(page.getByTestId("register-frame-category")).toHaveCount(0);
    await names.fill("חנות הכפר, מעדניית השוק");
    await advanceAndSubmit(page);
    const body = capture.body as Record<string, unknown>;
    expect(body, "the register POST must have been captured").not.toBeNull();
    expect(body.has_physical_location).toBe(false);
    expect(body.offers_delivery).toBe(false);
    expect(body.partner_stores).toEqual(["חנות הכפר", "מעדניית השוק"]);
  });
});
