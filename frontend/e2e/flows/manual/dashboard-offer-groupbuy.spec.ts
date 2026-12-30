import { test, expect, type Page, type Route } from "../_cloudinary-stub";
import { pickDate } from "../_pick-date";
import { signInAs } from "../_real-session";
import { layoutSettled } from "../_layout-settled";
import { setTime, timeField } from "../_time-select";
import he from "../../../messages/he.json";

// MEH-3446: the dashboard layout reads order-settings (lib/use-orders-tab.js).
// Unstubbed, it reaches Railway staging on a staging push, where ordering is on,
// and the fake token draws a 401 that logs the page out. 404 = ordering off.
test.beforeEach(async ({ page }) => {
  await page.route("**/producers/me/order-settings", (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not Found" }) }),
  );
  await page.route((url) => url.pathname === "/api/producers/me/posts", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
});

/**
 * Spec:     manual/dashboard-offer-groupbuy — MEH-1249 chunk 11i of 12
 * Purpose:  Convert the CONVERT-verdict rows of two small forms:
 *             MT:MEH-1898   the offer card's fifth type, "הטבה בניסוח חופשי":
 *                           six options, threshold fields unmounted, headline
 *                           required, error clears, a stale threshold is not
 *                           sent
 *             MT:MEH-992    the group-buy creation form: ₪ adornment, the
 *                           price-rule helper that turns red pre-submit, the
 *                           deadline helper, the one-line concept intro
 * Touches:  NO real backend. Reads route-fulfilled as chunks 11a–11h do;
 *           `PUT /producers/me` is captured and fulfilled; `/api/group-buys*`
 *           answers an empty list. No byte reaches a server.
 * Does NOT: cover the public-page and card rendering of a custom offer
 *           (MT:MEH-1898:5-6 — /producer/[id], home, /producers), mobile
 *           (:8), or the server's 422 for an unknown offer_type (:9 —
 *           backend/tests). The group-buy form is never submitted here.
 * Related:  app/[locale]/producer/dashboard/offer/page.js (MEH-3785);
 *           the edit tab's cards module (OffersCard, formerly :2019,
 *           OFFER_TYPES :2007, MAX_OFFER_HEADLINE :2016) ·
 *           app/[locale]/producer/dashboard/group-buys/page.js
 * History:  MEH-1249 chunk 11i.
 *
 * ─── MEH-1968 three conditions, stated because the rule requires it ────────
 *   1. No backend BEHAVIOUR is asserted — which controls mount, which button is
 *      blocked, what the client puts on the wire.
 *   2. `active_offer` is a Pydantic sub-model on PUT /producers/me; the group
 *      buys list has a response model; both are the same interception set the
 *      earlier chunks use.
 *   3. Writing an offer to the shared staging backend is a destructive write
 *      (Sapir 13/07).
 *
 * ─── Doc-vs-code drift found, REPORTED and not fixed ───────────────────────
 * D1 · MT:MEH-1898:1 says the dropdown's LAST option is the custom one. The
 *      select renders «אין הטבה פעילה» first (value "") and then OFFER_TYPES in
 *      code order, with `custom` last among the five — asserted as the exact
 *      six-option order the code renders.
 * D2 · MT:MEH-992:1 says the ₪ sits "on the right of the field". The Input's
 *      `startAdornment` is at the inline START, which in this RTL page IS the
 *      right; the field itself is `dir="ltr"` so the number reads LTR beside
 *      it. Asserted as "the adornment renders and the input is LTR", not as a
 *      pixel side.
 * D3 · (retired, MEH-3785) the `#offer` deep link — the offer left the edit
 *      page for /producer/dashboard/offer, reached from «כלים».
 * D4 · MT:MEH-992 opens the form via «קבוצת רכישה חדשה». That toggle renders
 *      only when at least one group buy exists (page.js:340); with none, the
 *      empty state's «יצירת הקבוצה הראשונה» is the way in. The 0-items path is
 *      what this spec exercises.
 */

// ── fixtures ───────────────────────────────────────────────────────────────

const IMG = "https://res.cloudinary.com/demo/image/upload/p.jpg";
const BASE = {
  id: 7, name: "מאפיית שקד", city: "חיפה", phone: "050-1234567", primary_contact_method: "whatsapp", whatsapp: "050-1234567",
  phone_verified: true, has_physical_location: true, offers_delivery: false, delivery_nationwide: false, delivery_areas: [],
  categories: [{ id: 2, name: "לחמים ואפייה" }], images: [IMG], products: [{ id: 1, name: "חלה" }],
  short_description: "מאפייה שכונתית", description: "מאפייה שכונתית קטנה בלב חיפה",
  locations: [{ id: 1, kind: "branch", is_primary: true, lat: 32.08, lng: 34.78, opening_hours: "א-ה 09:00-17:00" }],
  active_offer: null as unknown,
};

type Rec = { method: string; url: string; body: unknown };
async function stubEdit(page: Page, opts: { profile?: Record<string, unknown>; writes?: Rec[] } = {}): Promise<void> {
  const p = opts.profile ?? BASE;
  const writes = opts.writes;
  let lastPut: Record<string, unknown> = {};
  const json = (r: Route, s: number, b: unknown) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
  await signInAs(page, "producer");
  await page.route("**/auth/me", (r) => json(r, 200, { id: 42, email: "owner@example.com", name: "שקד", role: "producer", producer_id: 7 }));
  await page.route("**/favorites**", (r) => json(r, 200, []));
  await page.route("**/api/group-buys**", (r) => json(r, 200, []));
  // The child cards each read their own endpoint; unstubbed they 401 and bounce the tab to /login.
  await page.route("**/producers/me/alert-reach", (r) => json(r, 200, { new_product: 0, new_post: 0, new_post_now: 0 }));
  await page.route("**/producers/me/video", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ live: null, pending: null, pending_at: null, rejection_reason: null, status: "unchecked" }) })); // MEH-339 VideoCard
  await page.route("**/producers/me/social-consent", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false, source: null, at: null, queued_post: false }) })); // MEH-3326 SocialConsentToggle
  for (const sub of ["products", "locations", "name-change-requests", "kashrut-requests", "group-buys"]) {
    await page.route(`**/producers/me/${sub}**`, (r) => json(r, 200, []));
  }
  await page.route("**/producers/me/dashboard", (r) =>
    json(r, 200, { producer: { id: 7, name: BASE.name, slug: null, status: "approved", availability_state: "accepting_orders", vacation_until: null }, stats: {} }));
  await page.route("**/producers/me/analytics**", (r) =>
    json(r, 200, { profile_views: { total: 0, last_7d: 0 }, whatsapp_clicks: { total: 0, last_7d: 0 }, contact_clicks: { total: 0, last_7d: 0 },
      average_rating: null, total_reviews: 0, conversion_rate: "0%", top_cities: [], follower_count: 0, new_followers_this_week: 0 }));
  await page.route("**/producers/me", (r: Route) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      writes?.push({ method: "PUT", url: "/producers/me", body });
      // Stateful: the next GET answers with this PUT merged in, so a reload re-seeds from it.
      lastPut = { ...lastPut, ...body };
    }
    return json(r, 200, { ...p, status: "approved", ...lastPut });
  });
}

// ── MT:MEH-1898 — the offer card ───────────────────────────────────────────

test.describe("offer card — the custom type", () => {
  const typeSelect = (page: Page) => page.getByTestId("offer-type-select");
  const threshold = (page: Page) => page.getByTestId("offer-threshold-input");
  const unit = (page: Page) => page.getByTestId("offer-unit-select");
  const headline = (page: Page) => page.getByTestId("offer-headline-input");
  const expires = (page: Page) => page.getByTestId("offer-expires-input");
  const save = (page: Page) => page.getByTestId("offer-save");
  const headlineError = (page: Page) => page.getByTestId("offer-headline-error");
  const REQUIRED = "כתבו את ההטבה";

  /** MEH-3785: the offer has its own page under «כלים» (it was a card in the edit page's products group). */
  async function openOffer(page: Page) {
    await page.goto("/producer/dashboard/offer");
    await expect(page.getByTestId("offer-page"), "control: the offer page never rendered — every assertion here is void").toBeVisible({ timeout: 15_000 });
    await expect(typeSelect(page)).toBeVisible();
  }

  // MEH-3785: the way in is the «כלים» tile, one tap from the tab.
  test("the «הטבה» tile in «כלים» opens the offer page", async ({ page }) => {
    await stubEdit(page);
    // «כלים» also mounts the request-a-review card for an approved business,
    // which reads the review link; unstubbed, the fake token draws a 401
    // (run 45349726596, the unstubbed-call guard).
    await page.route("**/producers/me/review-link", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ url: "https://mehamakor.co.il/p/e2e?rt=e2e-review-invite" }) }));
    await page.goto("/producer/dashboard/tools");
    const tile = page.getByTestId("tools-offer-tile");
    await expect(tile).toBeVisible({ timeout: 15_000 });
    // The grid's group cards and the review card render after their reads, so
    // the tile can move under the pointer (MEH-3449).
    await layoutSettled(tile);
    await tile.click();
    await expect(page).toHaveURL(/\/producer\/dashboard\/offer$/);
    await expect(typeSelect(page)).toBeVisible();
  });

  // MT:MEH-1898:1 — drift D1: six options, «אין הטבה פעילה» first, the five types after it, custom last.
  // MEH-4423: «משלוח חינם» is offered only to a business that delivers, so this
  // case uses a delivering profile (BASE has a branch for «הנחה באיסוף עצמי»).
  test("the type select holds the five types plus «אין הטבה פעילה» — six options, custom last", async ({ page }) => {
    await stubEdit(page, { profile: { ...BASE, offers_delivery: true } });
    await openOffer(page);
    const options = typeSelect(page).locator("option");
    await expect(options).toHaveCount(6);
    await expect(options).toHaveText(["אין הטבה פעילה", "משלוח חינם", "מתנה", "הטבה להזמנה ראשונה", "הנחה באיסוף עצמי", "הטבה בניסוח חופשי"]);
    await expect(options.last()).toHaveAttribute("value", "custom");
  });

  // MEH-4423: BASE does not deliver, so the free-delivery type is not offered.
  test("a business that does not deliver is not offered «משלוח חינם»", async ({ page }) => {
    await stubEdit(page);
    await openOffer(page);
    const options = typeSelect(page).locator("option");
    await expect(options).toHaveText(["אין הטבה פעילה", "מתנה", "הטבה להזמנה ראשונה", "הנחה באיסוף עצמי", "הטבה בניסוח חופשי"]);
  });

  // MT:MEH-1898:2 — the threshold pair is unmounted, not disabled.
  test("choosing the custom type removes the threshold amount and unit from the DOM", async ({ page }) => {
    await stubEdit(page);
    await openOffer(page);
    await typeSelect(page).selectOption("gift_above");
    await expect(threshold(page)).toBeVisible();
    await expect(unit(page)).toBeVisible();
    await typeSelect(page).selectOption("custom");
    await expect(threshold(page)).toHaveCount(0);
    await expect(unit(page)).toHaveCount(0);
    await expect(headline(page)).toBeVisible();
  });

  // MT:MEH-1898:3 — with a valid expiry and no headline the save is blocked and the reason is under the field.
  test("a custom offer with an expiry but no headline blocks the save and says why", async ({ page }) => {
    await stubEdit(page);
    await openOffer(page);
    await typeSelect(page).selectOption("custom");
    await pickDate(page, expires(page), "2026-12-31");
    await expect(headlineError(page)).toHaveText(REQUIRED);
    await expect(save(page)).toBeDisabled();
  });

  // MT:MEH-1898:4 — typing a headline clears the error and unblocks.
  test("typing a headline clears the error and enables the save", async ({ page }) => {
    await stubEdit(page);
    await openOffer(page);
    await typeSelect(page).selectOption("custom");
    await pickDate(page, expires(page), "2026-12-31");
    await expect(headlineError(page)).toBeVisible();
    await headline(page).fill("צנצנת דבש קטנה לכל הזמנה");
    await expect(headlineError(page)).toHaveCount(0);
    await expect(save(page)).toBeEnabled();
  });

  // MT:MEH-1898:7 — a threshold typed under a previous type is not sent once the type is custom.
  test("a threshold left over from «מתנה» is not saved once the type is custom", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, { writes });
    await openOffer(page);
    await typeSelect(page).selectOption("gift_above");
    await threshold(page).fill("150");
    await unit(page).selectOption("ils");
    await typeSelect(page).selectOption("custom");
    await headline(page).fill("קופון 10% על ההזמנה הבאה");
    await pickDate(page, expires(page), "2026-12-31");
    // No unsaved banner on this page (the card reports dirty to nobody), so the
    // gate is the button itself: enabled, then still (MEH-3449).
    await expect(save(page)).toBeEnabled();
    await layoutSettled(save(page));
    await save(page).click();
    await expect.poll(() => writes.length, { message: "the PUT never left the browser" }).toBe(1);
    expect(writes[0].body).toEqual({
      active_offer: { offer_type: "custom", threshold_value: null, threshold_unit: null, headline: "קופון 10% על ההזמנה הבאה", expires_at: "2026-12-31" },
      seen: { active_offer: null },
    });
  });
});

// ── MT:MEH-992 — the group-buy creation form ───────────────────────────────

test.describe("group-buys screen — the two explanations", () => {
  test("«מה זה?» and the guide link share one line, and the text opens under both", async ({ page }) => {
    await stubEdit(page);
    await page.goto("/producer/dashboard/group-buys");
    const trigger = page.getByTestId("whats-this-group-buy");
    const guide = page.getByTestId("group-buys-guide-link");
    await expect(guide).toBeVisible();
    await trigger.click();
    const panel = page.getByText(he.whats_this.group_buy);
    await expect(panel).toBeVisible();
    // Read together and asked again: the page may still be settling.
    await expect(async () => {
      const [one, two, text] = await Promise.all([trigger.boundingBox(), guide.boundingBox(), panel.boundingBox()]);
      expect(Math.abs(one!.y + one!.height / 2 - (two!.y + two!.height / 2)), "on one line").toBeLessThanOrEqual(1);
      expect(two!.x + two!.width, "the guide link comes second, on the left").toBeLessThanOrEqual(one!.x);
      expect(text!.y, "the text is under both").toBeGreaterThanOrEqual(Math.max(one!.y + one!.height, two!.y + two!.height) - 1);
    }).toPass({ timeout: 5000 });
  });
});

test.describe("group-buy form — clarity", () => {
  async function openForm(page: Page) {
    await stubEdit(page);
    await page.goto("/producer/dashboard/group-buys");
    // With zero group buys the toggle is not rendered (page.js:340); the empty state's own
    // CTA opens the form — which is the real 0-items path, so that is what is exercised.
    const open = page.getByRole("button", { name: "יצירת הקבוצה הראשונה" });
    await expect(open, "control: the empty-state CTA never rendered — the page or its reads are broken").toBeVisible({ timeout: 15_000 });
    await open.click();
    await expect(page.getByRole("heading", { name: "קבוצת רכישה חדשה" })).toBeVisible();
  }
  const regular = (page: Page) => page.getByRole("spinbutton", { name: "מחיר רגיל" });
  const group = (page: Page) => page.getByRole("spinbutton", { name: "מחיר קבוצתי" });
  const helper = (page: Page) => page.getByText("המחיר הקבוצתי חייב להיות נמוך מהמחיר הרגיל.");

  // MT:MEH-992:1 — drift D2: the ₪ adornment renders beside each LTR price field.
  test("both price fields carry a ₪ adornment and read LTR", async ({ page }) => {
    await openForm(page);
    for (const field of [regular(page), group(page)]) {
      await expect(field).toHaveAttribute("type", "number");
      // Direction is asserted as computed — the `dir` may sit on the input or its wrapper.
      expect(await field.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
      // The adornment is the input's own sibling: Input.jsx:120-129 renders `startAdornment`
      // as an aria-hidden <span> right before the <input>, both direct children of one
      // `div.relative`. Reaching it through the parent — not an ancestor search for «₪» —
      // keeps the claim spatial: a ₪ rendered anywhere else in the form does not satisfy it.
      const adornment = field.locator("xpath=../span[@aria-hidden='true']");
      await expect(adornment).toHaveCount(1);
      await expect(adornment).toHaveText("₪");
      await expect(adornment).toBeVisible();
    }
  });

  // MT:MEH-992:2 — the price-rule helper is muted until the group price is not lower, then red — before any submit.
  test("the price-rule helper turns red when the group price is not below the regular price", async ({ page }) => {
    await openForm(page);
    await expect(helper(page)).toBeVisible();
    await expect(helper(page)).toHaveClass(/text-fg-muted/);
    await regular(page).fill("20");
    await group(page).fill("25");
    await expect(helper(page)).toHaveClass(/text-error/);
    await group(page).fill("15");
    await expect(helper(page)).toHaveClass(/text-fg-muted/);
  });

  // MT:MEH-992:3 — the deadline helper explains the date and names Israel time.
  test("the deadline field explains what the date means, in Israel time", async ({ page }) => {
    await openForm(page);
    // MEH-3955: a date and 24-hour selects, never datetime-local (AM/PM on an English phone).
    await expect(page.getByTestId("gb-deadline").locator("button[data-value]")).toBeVisible();
    const time = timeField(page, "מועד אחרון");
    await expect(page.locator('input[type="datetime-local"]')).toHaveCount(0);
    // 24-hour: «--» plus 00..23, and no AM/PM anywhere in the hour list.
    const hours = time.getByRole("combobox").first().locator("option");
    await expect(hours).toHaveCount(25);
    await expect(hours.filter({ hasText: /AM|PM/i })).toHaveCount(0);
    await setTime(time, "18:00");
    await expect(page.getByText("המועד האחרון להצטרפות, לפי שעון ישראל.")).toBeVisible();
  });

  // MT:MEH-992:4 — one line under the heading says what a group buy is.
  test("the form opens with a one-line concept intro under its heading", async ({ page }) => {
    await openForm(page);
    await expect(page.getByText("קבוצת רכישה: כשמספיק לקוחות מצטרפים, כולם מקבלים את המחיר הקבוצתי.")).toBeVisible();
  });
});
