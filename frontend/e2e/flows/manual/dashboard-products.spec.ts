import { test, expect, type Locator, type Page } from "../_cloudinary-stub";
import { signInAs } from "../_real-session";
import { layoutSettled } from "../_layout-settled";
import { openRowMenu } from "../_row-menu";
import type { Route } from "@playwright/test";
import { asShown } from "../_as-shown";

// MEH-3446: the dashboard layout reads order-settings (lib/use-orders-tab.js).
// Unstubbed, it reaches Railway staging on a staging push, where ordering is on,
// and the fake token draws a 401 that logs the page out. 404 = ordering off.
test.beforeEach(async ({ page }) => {
  await page.route("**/producers/me/order-settings", (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not Found" }) }),
  );
});

/**
 * Spec:     manual/dashboard-products
 * Purpose:  MEH-1249 chunk 11m — the DASHBOARD rows of MANUAL_TESTING «Product
 *           price validation (MEH-295 backend)»: the products card in the edit
 *           tab — mount, empty state, add (single price / range / legacy
 *           fallback), the four client-side price validations, labels that stay
 *           put while typing, the submit copy, the diet chips on add and edit,
 *           and the inline edit flow (open, save, legacy note, validation,
 *           cancel, switching rows) plus delete-with-dialog.
 * Touches:  no backend. /producers/me/products is a STATEFUL stub — GET lists,
 *           POST appends (with an id), PUT merges, DELETE removes — and every
 *           write is captured, so "add → the row shows the price" exercises the
 *           real list refresh on what the client sent. The edit tab's other
 *           reads (/producers/me, the child cards) are fulfilled as in chunks
 *           11c/11h. Default CI target.
 * Does NOT: touch the backend rows (1-7 — pytest / psql), the layout rows
 *           (20, 29-30), the dietary-cleanup smoke rows (21-27), or the
 *           consumer / register / admin surfaces (34-39) — other page groups.
 * Related:  components/ProductsSection.jsx (validateProductForm, handleAdd,
 *           startEdit/saveEdit, the two dialogs), lib/utils.js formatPriceRange,
 *           app/[locale]/producer/dashboard/edit/page.js (anchorId="products").
 * History:  MEH-1249 chunk 11m (creation).
 *
 * ON MOCKING INSIDE flows/ — the three conditions in frontend/e2e/CLAUDE.md
 * (MEH-1968), stated rather than assumed:
 *   1. No assertion is about backend BEHAVIOUR — which form renders, what the
 *      client validates before sending, what it sends, how a fixed list is
 *      shown. The server's own price rules are rows 1-7 and backend/tests'.
 *   2. The contract is pinned: ProductOut / ProductCreate (schemas.py) and the
 *      MEH-1938 product routes under /producers/me/products.
 *   3. Unmocked, every add / edit / delete here is a WRITE against the shared
 *      staging backend CI points at (e2e.yml:229-233) — the class Sapir's
 *      13/07 ruling forbids.
 *
 * MEH-1619 — shown discriminating (table in the PR body): three surgical
 * breaks, each red exactly one test here, the rest green.
 */

const IMG = "https://res.cloudinary.com/demo/image/upload/p.jpg";
const PROFILE = {
  id: 7, name: "מאפיית שקד", city: "חיפה", phone: "050-1234567", primary_contact_method: "whatsapp", whatsapp: "050-1234567",
  phone_verified: true, has_physical_location: true, offers_delivery: false, delivery_nationwide: false, delivery_areas: [],
  categories: [{ id: 2, name: "לחמים ואפייה" }], images: [IMG], products: [],
  short_description: "מאפייה שכונתית", description: "מאפייה שכונתית קטנה בלב חיפה",
  locations: [{ id: 1, kind: "branch", is_primary: true, lat: 32.08, lng: 34.78, opening_hours: "א-ה 09:00-17:00" }],
  status: "approved", top_product_id: null,
};

type Product = Record<string, unknown> & { id: number; name: string };
const product = (over: Partial<Product> & { id: number; name: string }): Product => ({
  description: null, image_url: null, price_min: 45, price_max: null, price_range: null,
  is_gluten_free: false, is_vegan: false, is_vegetarian: false, is_lactose_free: false, is_no_added_sugar: false, ...over,
});
type Rec = { method: string; url: string; body: unknown };

/** Seeds the edit tab; `rows` is the products "table" the stub mutates. */
async function stubEdit(page: Page, rows: Product[], writes: Rec[] = [], opts: { postDelayMs?: number } = {}) {
  const json = (r: Route, s: number, b: unknown) =>
    r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
  await signInAs(page, "producer");
  await page.route("**/auth/me", (r) => json(r, 200, { id: 42, email: "owner@example.com", name: "שקד", role: "producer", producer_id: 7 }));
  await page.route("**/users/me/favorites", (r) => json(r, 200, []));
  await page.route("**/api/group-buys**", (r) => json(r, 200, []));
  await page.route("**/producers/me/video", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ live: null, pending: null, pending_at: null, rejection_reason: null, status: "unchecked" }) })); // MEH-339 VideoCard
  await page.route("**/producers/me/social-consent", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false, source: null, at: null, queued_post: false }) })); // MEH-3326 SocialConsentToggle
  for (const sub of ["locations", "name-change-requests", "kashrut-requests", "group-buys"]) {
    await page.route(`**/producers/me/${sub}**`, (r) => json(r, 200, []));
  }
  await page.route("**/producers/me/dashboard", (r) =>
    json(r, 200, { producer: { id: 7, name: PROFILE.name, slug: null, status: "approved", availability_state: "accepting_orders", vacation_until: null }, stats: {} }));
  await page.route("**/producers/me/analytics**", (r) =>
    json(r, 200, { profile_views: { total: 0, last_7d: 0 }, whatsapp_clicks: { total: 0, last_7d: 0 }, contact_clicks: { total: 0, last_7d: 0 },
      average_rating: null, total_reviews: 0, conversion_rate: "0%", top_cities: [], follower_count: 0, new_followers_this_week: 0 }));
  let nextId = 1000;
  await page.route("**/producers/me/products", async (r: Route) => {
    const m = r.request().method();
    if (m === "GET") return json(r, 200, rows);
    if (m === "POST") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      writes.push({ method: "POST", url: "/producers/me/products", body });
      const created = product({ id: nextId++, name: String(body.name), ...body });
      rows.push(created);
      if (opts.postDelayMs) await new Promise((res) => setTimeout(res, opts.postDelayMs));
      return json(r, 201, created);
    }
    return r.fallback();
  });
  await page.route("**/producers/me/products/*", (r: Route) => {
    const m = r.request().method();
    const id = Number(r.request().url().split("/").pop());
    const i = rows.findIndex((x) => x.id === id);
    if (m === "PUT") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      writes.push({ method: "PUT", url: `/producers/me/products/${id}`, body });
      rows[i] = { ...rows[i], ...body }; return json(r, 200, rows[i]);
    }
    if (m === "DELETE") { writes.push({ method: "DELETE", url: `/producers/me/products/${id}`, body: null }); rows.splice(i, 1); return r.fulfill({ status: 204, body: "" }); }
    return r.fallback();
  });
  // MEH-4281: the add-product form reads how many customers a new product reaches.
  await page.route("**/producers/me/alert-reach", (r: Route) => json(r, 200, { new_product: 0, new_post: 0, new_post_now: 0 }));
  await page.route("**/producers/me", (r: Route) => json(r, 200, { ...PROFILE, products: rows }));
}

const card = (page: Page) => page.getByTestId("accordion-products");
const body = (page: Page) => page.locator('#products [role="region"]');
const addForm = (page: Page) => body(page).locator("form");
// MEH-4007: diet, allergens, storage, days and unit sit behind «פרטים נוספים» on a new product.
const openMoreDetails = async (page: Page) => {
  const toggle = addForm(page).getByTestId("product-more-details-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
};
const rowOf = (page: Page, name: string) =>
  body(page).locator('[data-testid="product-row"], [data-testid="product-row-top"]').filter({ hasText: name });

async function openProducts(page: Page) {
  await page.goto("/producer/dashboard/edit#products");
  await expect(card(page), "control: the products card never came on screen — every assertion here is void").toBeVisible({ timeout: 15_000 });
  await expect(body(page)).toBeVisible();
  // MEH-3449: the deep link is still settling (group switch, collapsing
  // sections, smooth scroll) — a click into a moving card can be lost without
  // an error (flows/_layout-settled.ts). The resolver's last navigation
  // puts the card's group in the URL; wait for it, then for quiet.
  await expect(page).toHaveURL(/[?&]group=/);
  await layoutSettled(card(page));
}
async function openAddForm(page: Page) {
  await body(page).getByRole("button", { name: /הוספת מוצר/ }).first().click();
  await expect(addForm(page).getByText("מוצר חדש", { exact: true })).toBeVisible();
}
const ERR = {
  required: "כשממלאים \"עד\", צריך למלא גם \"מ-\"", tooLow: "המחיר חייב להיות לפחות 1 ₪", tooHigh: "המחיר לא יכול לעבור 10,000 ₪", maxBelowMin: "המחיר ב\"עד\" צריך להיות גבוה מהמחיר ב\"מ-\"",
};

// ── MT rows 8-13 — mount, empty state, add, display ─────────────────────────

test.describe("products card — mount and add", () => {
  // MT:MEH-295:8 — the section is a card of the edit tab, headed «מוצרים», with its "where it appears" line.
  test("the products card mounts in the edit tab with its heading and where-line", async ({ page }) => {
    await stubEdit(page, [product({ id: 1, name: "חלה" })]);
    await openProducts(page);
    await expect(card(page)).toContainText("מוצרים");
    await expect(body(page).getByText("המוצרים יוצגו ברשימה בחנות שלכם, עם השם, התיאור והמחיר שממלאים כאן.")).toBeVisible();
    await expect(rowOf(page, "חלה")).toBeVisible();
  });

  // MT:MEH-295:9 — zero products: the empty state with its sample card, and the single CTA. Live copy differs from the doc's.
  test("with no products the empty state shows the sample card and one CTA", async ({ page }) => {
    await stubEdit(page, []);
    await openProducts(page);
    await expect(body(page).getByText("הוסיפו את המוצר הראשון שלכם")).toBeVisible();
    await expect(body(page).getByText("לחם מחמצת כוסמין")).toBeVisible();
    await expect(body(page).getByText("32\u00A0₪ לכיכר")).toBeVisible();
    // The header «הוספת מוצר» is suppressed while empty (MEH-1097 F14): exactly one add affordance.
    await expect(body(page).getByRole("button", { name: /הוספת מוצר/ })).toHaveCount(1);
    await expect(body(page).getByRole("button", { name: "הוספת מוצר ראשון" })).toBeVisible();
    await expect(body(page).getByTestId("top-product-hint")).toHaveText("הוסיפו מוצר כדי לבחור מוצר מוביל.");
  });

  // MT:MEH-295:11 — a range renders «50–80 ₪» and posts both prices.
  test("adding a range shows «50–80 ₪» on the new row and posts both prices", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
    await openProducts(page);
    await openAddForm(page);
    await addForm(page).getByLabel("שם המוצר").fill("טסט-טווח");
    await addForm(page).getByLabel(/^מחיר מ-/).fill("50");
    await addForm(page).getByLabel(/^מחיר עד/).fill("80");
    await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
    await expect(page.getByText("המוצר נוסף")).toBeVisible();
    await expect(rowOf(page, "טסט-טווח")).toContainText("\u206650–80\u2069\u00A0₪") // no-break space before ₪, MEH-3816;
    expect(writes.map((w) => w.method)).toEqual(["POST"]);
    expect(writes[0].body).toMatchObject({ name: "טסט-טווח", price_min: 50, price_max: 80 });
  });

  // MT:MEH-295:12 — a single price renders «45₪» and posts price_max: null.
  test("adding a single price shows «45₪» and posts price_max null", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
    await openProducts(page);
    await openAddForm(page);
    await addForm(page).getByLabel("שם המוצר").fill("טסט-יחיד");
    await addForm(page).getByLabel(/^מחיר מ-/).fill("45");
    await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
    await expect(rowOf(page, "טסט-יחיד")).toContainText("45\u00A0₪");
    await expect(rowOf(page, "טסט-יחיד")).not.toContainText("–");
    expect(writes[0].body).toMatchObject({ name: "טסט-יחיד", price_min: 45, price_max: null });
  });

  // MEH-4467: Chromium drops a comma typed into a number field, so «12,50» was saved as 1250.
  for (const [typed, saved] of [["12,50", 12.5], ["1,250", 1250]] as const) {
    test(`a price typed as «${typed}» is saved as ${saved}`, async ({ page }) => {
      const writes: Rec[] = [];
      await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
      await openProducts(page);
      await openAddForm(page);
      await addForm(page).getByLabel("שם המוצר").fill("טסט-פסיק");
      await addForm(page).getByLabel(/^מחיר מ-/).click();
      await page.keyboard.type(typed);
      await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].body).toMatchObject({ price_min: saved });
    });
  }

  // MEH-2924 — no price: the row says «מחיר בפנייה» and the POST carries null, never 0.
  test("adding a product with no price shows «מחיר בפנייה» and posts price_min null", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
    await openProducts(page);
    await openAddForm(page);
    await addForm(page).getByLabel("שם המוצר").fill("טסט-עונה");
    await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
    await expect(rowOf(page, "טסט-עונה")).toContainText("מחיר בפנייה");
    expect(writes[0].body).toMatchObject({ name: "טסט-עונה", price_min: null, price_max: null });
  });

  // MT:MEH-295:13 — a legacy row (price_min NULL, price_range set) shows the legacy string as-is.
  test("a legacy product with only price_range shows that string on its row", async ({ page }) => {
    await stubEdit(page, [product({ id: 1, name: "ריבה ישנה", price_min: null, price_range: "₪45/ק״ג" })]);
    await openProducts(page);
    await expect(rowOf(page, "ריבה ישנה")).toContainText("₪45/ק״ג");
  });
});

// ── MT rows 14-19 — the add form's client-side validation and copy ──────────

test.describe("products card — add form validation", () => {
  const cases = [
    // MEH-2924: an empty price is allowed now («מחיר בפנייה»); only «עד» without «מ-» is refused.
    { row: 14, title: "\"עד\" without \"מ-\" is refused with the \"מ-\" error", min: "", max: "40", msg: ERR.required },
    { row: 15, title: "a min price below 1 is refused", min: "0", max: "", msg: ERR.tooLow },
    { row: 16, title: "a price over the 10,000 cap is refused", min: "10001", max: "", msg: ERR.tooHigh },
    { row: 17, title: "a max below the min is refused", min: "50", max: "30", msg: ERR.maxBelowMin },
  ];
  for (const c of cases) {
    // MT:MEH-295:14 · MT:MEH-295:15 · MT:MEH-295:16 · MT:MEH-295:17 — one test per message; none may POST.
    test(`row ${c.row}: ${c.title}`, async ({ page }) => {
      const writes: Rec[] = [];
      await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
      await openProducts(page);
      await openAddForm(page);
      await addForm(page).getByLabel("שם המוצר").fill("טסט-ולידציה");
      if (c.min !== "") await addForm(page).getByLabel(/^מחיר מ-/).fill(c.min);
      if (c.max !== "") await addForm(page).getByLabel(/^מחיר עד/).fill(c.max);
      await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
      await expect(addForm(page).getByText(asShown(c.msg))).toBeVisible();
      const posted = await expect.poll(() => writes.length, { timeout: 1_500 }).toBeGreaterThan(0).then(() => true).catch(() => false);
      expect(posted, "a client-side validation failure must not POST").toBe(false);
    });
  }

  // MT:MEH-295:18 — the labels stay above the fields while typing (no placeholder-only form).
  test("labels stay visible above name, description and price while typing", async ({ page }) => {
    await stubEdit(page, [product({ id: 1, name: "חלה" })]);
    await openProducts(page);
    await openAddForm(page);
    await addForm(page).getByLabel("שם המוצר").fill("לחם מחמצת");
    await addForm(page).getByLabel("תיאור קצר").fill("כיכר 750 גרם");
    await addForm(page).getByLabel(/^מחיר מ-/).fill("32");
    for (const label of ["שם המוצר", "תיאור קצר", "מחיר מ-", "מחיר עד"]) {
      await expect(addForm(page).locator("label").filter({ hasText: label })).toBeVisible();
    }
  });

  // MT:MEH-295:19 — submit copy. Doc: «הוסיפי מוצר» / «מוסיפה...» (feminine); live: «הוספת מוצר» / «בהוספה…».
  test("the submit reads «הוספת מוצר», and «בהוספה…» while the POST is in flight", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה" })], writes, { postDelayMs: 1_200 });
    await openProducts(page);
    await openAddForm(page);
    const submit = addForm(page).getByRole("button", { name: /^(הוספת מוצר|בהוספה…)$/ });
    await expect(submit).toHaveText("הוספת מוצר");
    await addForm(page).getByLabel("שם המוצר").fill("טסט-קופי");
    await addForm(page).getByLabel(/^מחיר מ-/).fill("12");
    await submit.click();
    await expect(submit).toHaveText("בהוספה…");
    await expect(submit).toBeDisabled();
    await expect(rowOf(page, "טסט-קופי")).toBeVisible();
  });
});

// ── MT rows 28, 31-33 — the diet chips on add and edit ──────────────────────

test.describe("products card — diet chips", () => {
  const CHIPS = ["ללא גלוטן", "טבעוני", "צמחוני", "ללא לקטוז", "ללא סוכר מוסף"];

  // MT:MEH-295:28 — the doc says three checkboxes; live: FIVE aria-pressed chips under «סימוני תזונה».
  test("the add form carries five diet chips, all unpressed, under the diet heading", async ({ page }) => {
    await stubEdit(page, [product({ id: 1, name: "חלה" })]);
    await openProducts(page);
    await openAddForm(page);
    await openMoreDetails(page);
    const group = addForm(page).getByRole("group", { name: "סימוני תזונה" });
    await expect(group.getByRole("button")).toHaveCount(5);
    for (const label of CHIPS) await expect(group.getByRole("button", { name: label })).toHaveAttribute("aria-pressed", "false");
    await expect(addForm(page).getByRole("checkbox")).toHaveCount(0);
  });

  // MT:MEH-295:31 — pressing «טבעוני» puts is_vegan on the wire, and only that flag.
  test("pressing «טבעוני» posts is_vegan true and leaves the other flags false", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה" })], writes);
    await openProducts(page);
    await openAddForm(page);
    await addForm(page).getByLabel("שם המוצר").fill("סלט טבעוני");
    await addForm(page).getByLabel(/^מחיר מ-/).fill("30");
    await openMoreDetails(page);
    const vegan = addForm(page).getByRole("button", { name: "טבעוני" });
    await vegan.click();
    await expect(vegan).toHaveAttribute("aria-pressed", "true");
    await addForm(page).getByRole("button", { name: "הוספת מוצר" }).click();
    await expect(rowOf(page, "סלט טבעוני")).toBeVisible();
    expect(writes[0].body).toMatchObject({ is_vegan: true, is_gluten_free: false, is_vegetarian: false, is_lactose_free: false, is_no_added_sugar: false });
  });

  // MT:MEH-295:32 · MT:MEH-295:33 — the edit form shows the chips with the product's state; unpressing puts is_vegan false on the PUT.
  test("the edit form shows the five chips with the saved state, and unpressing «טבעוני» PUTs is_vegan false", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, [product({ id: 1, name: "חלה", is_vegan: true })], writes);
    await openProducts(page);
    await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
    const form = body(page).locator("form");
    const vegan = form.getByRole("button", { name: "טבעוני" });
    await expect(form.getByRole("group", { name: "סימוני תזונה" }).getByRole("button")).toHaveCount(5);
    await expect(vegan).toHaveAttribute("aria-pressed", "true");
    await vegan.click();
    await expect(vegan).toHaveAttribute("aria-pressed", "false");
    await form.getByRole("button", { name: "שמירת השינויים" }).click();
    await expect(page.getByText("המוצר עודכן")).toBeVisible();
    expect(writes.map((w) => w.method)).toEqual(["PUT"]);
    expect(writes[0].body).toMatchObject({ is_vegan: false });
  });
});

// ── MT rows 40-46 + 10 — the inline edit flow and delete ────────────────────

test.describe("products card — edit flow", () => {
  const two = () => [product({ id: 1, name: "חלה", price_min: 18, price_max: 24, description: "חלה קלועה" }), product({ id: 2, name: "לחם שיפון", price_min: 32 })];

  // MT:MEH-295:40 — «עריכת» swaps the row for the inline form, prefilled.
  test("«עריכת» replaces the row with a prefilled inline form headed «עריכת מוצר»", async ({ page }) => {
    await stubEdit(page, two());
    await openProducts(page);
    await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
    const form = body(page).locator("form");
    await expect(form.getByText("עריכת מוצר")).toBeVisible();
    await expect(form.getByLabel("שם המוצר")).toHaveValue("חלה");
    await expect(form.getByLabel("תיאור קצר")).toHaveValue("חלה קלועה");
    await expect(form.getByLabel(/^מחיר מ-/)).toHaveValue("18");
    await expect(form.getByLabel(/^מחיר עד/)).toHaveValue("24");
    // The row itself is gone while editing; the other row is untouched.
    await expect(rowOf(page, "חלה")).toHaveCount(0);
    await expect(rowOf(page, "לחם שיפון")).toBeVisible();
  });

  // MT:MEH-295:41 — edit the name only → «שמרו שינויים» → display mode with the new name, one PUT.
  test("changing only the name and saving returns the row in display mode with the new name", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, two(), writes);
    await openProducts(page);
    await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
    const form = body(page).locator("form");
    await form.getByLabel("שם המוצר").fill("חלה קלועה לשבת");
    await form.getByRole("button", { name: "שמירת השינויים" }).click();
    await expect(rowOf(page, "חלה קלועה לשבת")).toBeVisible();
    await expect(body(page).locator("form")).toHaveCount(0);
    expect(writes.map((w) => [w.method, w.url])).toEqual([["PUT", "/producers/me/products/1"]]);
    expect(writes[0].body).toMatchObject({ name: "חלה קלועה לשבת", price_min: 18, price_max: 24 });
  });

  // MT:MEH-295:42 — editing a legacy product shows the legacy note and an empty min.
  test("editing a legacy product shows the legacy-price note and an empty min field", async ({ page }) => {
    await stubEdit(page, [product({ id: 3, name: "ריבה ישנה", price_min: null, price_range: "₪45/ק״ג" })]);
    await openProducts(page);
    await rowOf(page, "ריבה ישנה").getByRole("button", { name: "עריכת ריבה ישנה" }).click();
    const form = body(page).locator("form");
    await expect(form.getByText("המחיר הקיים: ₪45/ק״ג. כדי לעדכן אותו, כתבו מחיר במספרים.")).toBeVisible();
    await expect(form.getByLabel(/^מחיר מ-/)).toHaveValue("");
  });

  // MT:MEH-295:43 · MT:MEH-295:44 — the same validation runs on edit; nothing is PUT.
  for (const c of [
    { row: 43, title: "min 0 on edit is refused", min: "0", max: "", msg: ERR.tooLow },
    { row: 44, title: "max below min on edit is refused", min: "50", max: "30", msg: ERR.maxBelowMin },
  ]) {
    test(`row ${c.row}: ${c.title}`, async ({ page }) => {
      const writes: Rec[] = [];
      await stubEdit(page, two(), writes);
      await openProducts(page);
      await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
      const form = body(page).locator("form");
      await form.getByLabel(/^מחיר מ-/).fill(c.min);
      await form.getByLabel(/^מחיר עד/).fill(c.max);
      await form.getByRole("button", { name: "שמירת השינויים" }).click();
      await expect(form.getByText(asShown(c.msg))).toBeVisible();
      const put = await expect.poll(() => writes.length, { timeout: 1_500 }).toBeGreaterThan(0).then(() => true).catch(() => false);
      expect(put, "a client-side validation failure must not PUT").toBe(false);
    });
  }

  // MT:MEH-295:45 — «בטלו» closes the form; the row shows the ORIGINAL name; nothing is PUT.
  test("cancelling an edit closes the form and keeps the original name, with no PUT", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, two(), writes);
    await openProducts(page);
    await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
    const form = body(page).locator("form");
    await form.getByLabel("שם המוצר").fill("שם שלא יישמר");
    await form.getByRole("button", { name: "ביטול", exact: true }).filter({ hasText: "ביטול" }).click();
    await expect(body(page).locator("form")).toHaveCount(0);
    await expect(rowOf(page, "חלה")).toBeVisible();
    await expect(rowOf(page, "שם שלא יישמר")).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });

  // MT:MEH-295:46 — opening B's editor while A's is open returns A to display mode; one form at a time.
  test("opening a second row's editor returns the first to display mode", async ({ page }) => {
    await stubEdit(page, two());
    await openProducts(page);
    await rowOf(page, "חלה").getByRole("button", { name: "עריכת חלה" }).click();
    await expect(body(page).locator("form")).toHaveCount(1);
    await expect(rowOf(page, "חלה")).toHaveCount(0);
    await rowOf(page, "לחם שיפון").getByRole("button", { name: "עריכת לחם שיפון" }).click();
    await expect(body(page).locator("form")).toHaveCount(1);
    await expect(body(page).locator("form").getByLabel("שם המוצר")).toHaveValue("לחם שיפון");
    await expect(rowOf(page, "חלה")).toBeVisible();
    await expect(rowOf(page, "לחם שיפון")).toHaveCount(0);
  });

  // MT:MEH-295:10 — the end-to-end row's third leg: delete asks in a dialog; cancel keeps the row; confirm removes it, «ביטול» in the toast brings it back (MEH-4467), and the DELETE leaves when the toast closes.
  test("delete asks in a dialog — cancel keeps the row and sends nothing; confirm removes it, undo restores it, the DELETE leaves with the toast", async ({ page }) => {
    const writes: Rec[] = [];
    await stubEdit(page, two(), writes);
    await openProducts(page);
    await openRowMenu(rowOf(page, "לחם שיפון").getByRole("button", { name: "אפשרויות עבור: לחם שיפון" }));
    await page.getByRole("menuitem", { name: "מחיקה" }).click();
    const dialog = page.getByRole("dialog", { name: 'למחוק את "לחם שיפון"?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText("אחרי המחיקה יהיו לכם כמה שניות לבטל אותה. אחר כך אי אפשר להחזיר את המוצר.")).toBeVisible();
    await dialog.getByRole("button", { name: "חזרה" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(rowOf(page, "לחם שיפון")).toBeVisible();
    expect(writes, "cancel must not DELETE").toHaveLength(0);

    const confirmDelete = async () => {
      await openRowMenu(rowOf(page, "לחם שיפון").getByRole("button", { name: "אפשרויות עבור: לחם שיפון" }));
      await page.getByRole("menuitem", { name: "מחיקה" }).click();
      await page.getByRole("dialog", { name: 'למחוק את "לחם שיפון"?' }).getByRole("button", { name: "מחיקה" }).click();
      await expect(page.getByText("המוצר נמחק")).toBeVisible();
      await expect(rowOf(page, "לחם שיפון")).toHaveCount(0);
      await expect(rowOf(page, "חלה")).toBeVisible();
    };
    await confirmDelete();
    await page.getByTestId("toast-action").click();
    await expect(rowOf(page, "לחם שיפון")).toBeVisible();
    await expect(page.getByText("המוצר נמחק")).toHaveCount(0);
    expect(writes, "undo must not DELETE").toHaveLength(0);

    await confirmDelete();
    await expect.poll(() => writes.length, { message: "the DELETE never left the browser", timeout: 15_000 }).toBe(1);
    expect(writes.map((w) => [w.method, w.url])).toEqual([["DELETE", "/producers/me/products/2"]]);
  });

  // MEH-4821: the menu fitted the window but opened under the cookie notice, so «מחיקה» on a low row took no tap until the notice was answered.
  // 40px above it: under the ⋮ the menu fits the window but not the room above the notice. Closer, it flips up either way and this proves nothing.
  // The scroll closes the menu, so it is opened again there.
  const reopenJustAboveNotice = async (trigger: Locator) => {
    await trigger.evaluate((el) => {
      const top = document.querySelector('[data-testid="cookie-banner"]')!.getBoundingClientRect().top;
      window.scrollBy({ top: el.getBoundingClientRect().bottom - top + 40, behavior: "instant" });
    });
    await layoutSettled(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await trigger.click();
  };
  for (const { row, where, place } of [
    { row: 1, where: "mid-screen", place: async () => {} },
    { row: 9, where: "just above the notice", place: reopenJustAboveNotice },
  ]) {
    test(`the ⋮ of row ${row}, ${where}, opens where every item takes the tap while the cookie notice is up`, async ({ page }) => {
      const writes: Rec[] = [];
      await stubEdit(page, Array.from({ length: 9 }, (_, i) => product({ id: i + 1, name: `מוצר מספר ${i + 1}` })), writes);
      await openProducts(page);
      const notice = page.getByTestId("cookie-banner");
      await expect(notice, "control: the notice is unanswered").toBeVisible();
      const name = `מוצר מספר ${row}`;
      const trigger = rowOf(page, name).getByRole("button", { name: `אפשרויות עבור: ${name}` });
      await openRowMenu(trigger);
      await place(trigger);
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await layoutSettled(menu);
      const items = menu.getByRole("menuitem");
      await expect(items).toHaveText(["עריכה", "שכפול", "מחיקה"]);
      const covered = await items.evaluateAll((els) =>
        els.flatMap((el) => {
          const r = el.getBoundingClientRect();
          return [r.top + 2, r.bottom - 2]
            .map((y) => document.elementFromPoint(r.left + r.width / 2, y))
            .filter((hit) => !el.contains(hit))
            .map((hit) => `${el.textContent} is under ${hit?.closest("[data-testid]")?.getAttribute("data-testid") ?? hit?.tagName ?? "the screen edge"}`);
        }));
      expect(covered).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(trigger, "Escape gives the focus back to the ⋮").toBeFocused();
      await trigger.click();
      await items.filter({ hasText: "מחיקה" }).click();
      const dialog = page.getByRole("dialog", { name: `למחוק את "${name}"?` });
      await dialog.getByRole("button", { name: "חזרה" }).click();
      await expect(dialog).toHaveCount(0);
      await expect(notice, "the notice is still there to answer").toBeVisible();
      expect(writes).toHaveLength(0);
    });
  }
});
