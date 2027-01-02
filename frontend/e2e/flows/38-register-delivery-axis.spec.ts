import { test, expect, type Page, type Route } from "./_cloudinary-stub";
import { pickCity } from "./_pick-city";
import { checkSettled } from "./_check-settled";

/**
 * Spec:     38-register-delivery-axis
 * Purpose:  MEH-2107, re-cut by MEH-2668 onto MEH-2640's single question.
 *           #3960 replaced the two delivery checkboxes, the nationwide toggle
 *           and the city picker on DETAILS with ONE required radio —
 *           «איך קונים אצלכם?» (onsite / delivery / both). This spec drives
 *           that radio and asserts what reaches the POST body.
 * Touches:  /register/producer, rendered. GET /categories, GET /api/cities and
 *           POST /auth/register/producer are route-mocked (captured, never
 *           reached) — same rationale as flows/18 (MEH-1502: no real
 *           businesses on a shared target).
 * Does NOT: assert delivery areas — they moved to the dashboard
 *           (EditTabDeliveryCard.test.jsx owns them), nor Hebrew copy: every
 *           locator is a data-testid.
 * History:  MEH-2107 (creation) · MEH-2668 (re-cut after #3960) · MEH-4006
 *           (arranged moved under the place box as a «when» pick).
 *
 * ── STATES ──────────────────────────────────────────────────────────────────
 *   boxes : none ticked (default) / place, delivery, or both
 *   when  : closed until the place box is ticked (MEH-4006) / open, fixed hours picked / «בתיאום מראש» picked
 *   error : hidden (default) / shown (advance with nothing selected) / cleared
 *   body  : each option maps to its own (has_physical_location, offers_delivery)
 */

const REGISTER_POST = "**/auth/register/producer";

/** Mocks every backend call the wizard makes on this path. */
async function mockBackend(page: Page, capture: { body: unknown }): Promise<void> {
  await page.route("**/categories", (route: Route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      // MEH-2139: the popular grid keys by `slug`; a slug-less stub renders no chip.
      body: JSON.stringify([{ id: 1, name: "חלב וגבינות", slug: "dairy" }]),
    }),
  );
  // The picker debounces GET /cities?q=. One deterministic hit, so the typed
  // path (test 4) does not depend on whichever backend the target proxies to.
  await page.route("**/api/cities*", (route: Route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(["חיפה"]) }),
  );
  await page.route(REGISTER_POST, (route: Route) => {
    if (route.request().method() !== "POST") return route.continue();
    capture.body = route.request().postDataJSON();
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ whatsapp_sent: true }),
    });
  });
}

/** ACCOUNT → DETAILS with the other DETAILS fields filled, radio untouched. */
async function reachDetails(page: Page): Promise<void> {
  await page.goto("/register/producer?way=form");
  await expect(page.getByTestId("register-frame-account")).toBeVisible();
  await page.getByTestId("register-account-name").fill("טסט בדיקה");
  await page.getByTestId("register-account-email").fill(`axis+${Date.now()}@mehamakor.online`);
  await page.getByTestId("register-account-password").fill("Abcdefgh1234");
  await page.getByTestId("register-account-next").click();
  await expect(page.getByTestId("register-frame-details")).toBeVisible();
  await page.getByTestId("register-details-name").fill("העסק שלי");
  await page.getByTestId("register-details-phone").fill("0501234567");
  await pickCity(page.getByTestId("register-details-city"), "תל אביב"); // MEH-2241 chunk B: the gate needs a picked town, not typed text
  // The question itself — the anchor a form without it fails on.
  await expect(page.getByTestId("register-fulfilment")).toBeVisible();
}

/** DETAILS → CATEGORY → STORY → submit. */
async function advanceAndSubmit(page: Page): Promise<void> {
  await page.getByTestId("register-details-next").click();
  await expect(page.getByTestId("register-frame-category")).toBeVisible();
  await page.getByTestId("category-chip-1").click();
  // MEH-3656: CATEGORY is the last business frame — it carries the consent
  // boxes and «הצטרפו»; the story step left the business path.
  for (const cb of await page.getByTestId("register-frame-category").getByRole("checkbox").all()) {
    await cb.check();
  }
  await page.getByTestId("register-category-submit").click();
  await expect(page.getByTestId("register-frame-confirm")).toBeVisible({ timeout: 10_000 });
}

// MEH-2939: checkboxes, not radios. «גם וגם» is two boxes ticked.
// MEH-2447 added «בתיאום מראש» (arranged); MEH-4006 moved it under the place
// box as the «when» pick, so the boxes are two again.
const BOXES = ["onsite", "delivery"] as const;
type Case = { name: string; tick: (typeof BOXES)[number][]; when: "arranged"[]; has_physical_location: boolean; offers_delivery: boolean; by_arrangement: boolean };
const CASES: Case[] = [
  { name: "onsite", tick: ["onsite"], when: [], has_physical_location: true, offers_delivery: false, by_arrangement: false },
  { name: "delivery", tick: ["delivery"], when: [], has_physical_location: false, offers_delivery: true, by_arrangement: false },
  { name: "both boxes", tick: ["onsite", "delivery"], when: [], has_physical_location: true, offers_delivery: true, by_arrangement: false },
  { name: "arranged + delivery", tick: ["onsite", "delivery"], when: ["arranged"], has_physical_location: true, offers_delivery: true, by_arrangement: true },
];

test.describe("MEH-2640 — «איך קונים אצלכם?» on DETAILS", () => {
  test("default: no option pre-selected, no error", async ({ page }) => {
    await mockBackend(page, { body: null });
    await reachDetails(page);
    for (const v of BOXES) await expect(page.getByTestId(`register-fulfilment-${v}`)).not.toBeChecked();
    // MEH-4006: «מתי אפשר להגיע?» opens only after the place box is ticked.
    await expect(page.getByTestId("register-fulfilment-when")).toHaveCount(0);
    await expect(page.getByTestId("register-fulfilment-both")).toHaveCount(0);
    await expect(page.getByTestId("register-fulfilment-error")).toHaveCount(0);
  });

  test("unanswered: «הבא» shows the error and DETAILS does not advance; answering clears it", async ({ page }) => {
    await mockBackend(page, { body: null });
    await reachDetails(page);
    await page.getByTestId("register-details-next").click();
    await expect(page.getByTestId("register-fulfilment-error")).toBeVisible();
    const advanced = await page
      .getByTestId("register-frame-category")
      .waitFor({ state: "visible", timeout: 2_000 })
      .then(() => true)
      .catch(() => false);
    expect(advanced, "the required gate must block DETAILS → CATEGORY").toBe(false);
    await expect(page.getByTestId("register-frame-details")).toBeVisible();

    await checkSettled(page.getByTestId("register-fulfilment-delivery"));
    await expect(page.getByTestId("register-fulfilment-error")).toHaveCount(0);
  });

  // MEH-3918: the «כבר יש עמוד לעסק הזה» answer lands late (600 ms debounce,
  // then the backend). Held here until after «הבא», as on a slow staging
  // backend, it must push nothing on the form: the question and «הבא» stay put.
  test("a late «already has a page» notice moves neither the question nor «הבא»", async ({ page }) => {
    await mockBackend(page, { body: null });
    let release: () => void = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route("**/producer-identity-check", async (route: Route) => {
      await held;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ match: { owner_email: null } }) });
    });
    let before;
    try {
      await reachDetails(page);
      await page.getByTestId("register-details-next").click();
      await expect(page.getByTestId("register-fulfilment-error")).toBeVisible();
      before = {
        question: await page.getByTestId("register-fulfilment").boundingBox(),
        next: await page.getByTestId("register-details-next").boundingBox(),
      };
    } finally {
      release(); // never leave the held route pending past a failed step
    }
    await expect(page.getByTestId("register-identity-check")).toBeVisible();
    const after = {
      question: await page.getByTestId("register-fulfilment").boundingBox(),
      next: await page.getByTestId("register-details-next").boundingBox(),
    };
    expect(before.question && after.question, "the question renders").toBeTruthy();
    // 0.5px: sub-pixel rounding only; the bug moved them by the notice's height.
    expect(after.question!.y, "the notice must not push the question down").toBeCloseTo(before.question!.y, 0);
    expect(after.next!.y, "the notice must not push \"הבא\" down").toBeCloseTo(before.next!.y, 0);
  });

  for (const c of CASES) {
    test(`«${c.name}» reaches the POST body as its own pair of flags`, async ({ page }) => {
      const capture = { body: null as unknown };
      await mockBackend(page, capture);
      await reachDetails(page);
      // MEH-4006: «arranged» is not a box any more: it is the «when» pick
      // under the ticked place box (onsite). The case lists the boxes and the pick.
      for (const v of c.tick) await checkSettled(page.getByTestId(`register-fulfilment-${v}`));
      for (const v of c.when) {
        const opt = page.getByTestId("register-fulfilment-when").locator(`[data-value="${v}"]`);
        await opt.click();
        await expect(opt).toHaveAttribute("aria-checked", "true");
      }
      await advanceAndSubmit(page);
      const body = capture.body as Record<string, unknown>;
      expect(body, "the register POST must have been captured").not.toBeNull();
      expect(body.has_physical_location).toBe(c.has_physical_location);
      expect(body.offers_delivery).toBe(c.offers_delivery);
      expect(body.by_arrangement).toBe(c.by_arrangement);
      // The re-cut must not keep posting what step 2 no longer collects.
      for (const gone of ["delivery_cities", "delivery_nationwide"]) {
        expect(body, `step 2 no longer collects ${gone}`).not.toHaveProperty(gone);
      }
      // The form state still carries an empty address/lat/lng (the dashboard
      // fills them later); whatever is sent must be empty, never a stale value.
      for (const empty of ["address", "lat", "lng"]) {
        expect(body[empty] ?? null, `${empty} is empty at registration`).toBeFalsy();
      }
    });
  }
});
