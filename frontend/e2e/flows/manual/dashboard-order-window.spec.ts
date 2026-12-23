import { test, expect, type Page, type Route } from "../_cloudinary-stub";
import { signInAs } from "../_real-session";
import { clickSaveAfterEdit } from "../_save-after-edit";
import { layoutSettled } from "../_layout-settled";
import { expectTime, setTime, timeField } from "../_time-select";
import { MAX_ORDER_RANGES_PER_DAY, nextOrderRange } from "../../../lib/order-window-editor";

// MEH-3446: the dashboard layout reads order-settings (lib/use-orders-tab.js).
// Unstubbed, it reaches Railway staging on a staging push, where ordering is on,
// and the fake token draws a 401 that logs the page out. 404 = ordering off.
test.beforeEach(async ({ page }) => {
  await page.route("**/producers/me/order-settings", (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not Found" }) }),
  );
});

/**
 * Spec:     manual/dashboard-order-window — MEH-1249 chunk 11e of 12
 * Purpose:  Convert the CONVERT-verdict rows of the order-window card
 *           ("מתי מקבלים הזמנות", anchor #order-window) in the edit tab:
 *             MT:MEH-1869   several ranges per day — add / cap / remove /
 *                           overlap / adjacency / legacy seed
 * Touches:  NO real backend. Reads are route-fulfilled as chunks 11a–11d do.
 *           `PUT /producers/me` is CAPTURED and fulfilled, and the GET stub
 *           answers with the LAST captured PUT merged in — so a reload after a
 *           save exercises the seed parser on what the client sent. That is a
 *           client round-trip, not persistence: no byte reaches a server.
 * Does NOT: cover the public-page status between ranges (MT:MEH-1869:8 —
 *           /producer/[id] page group, lib/order-window-status status helper), or
 *           mobile (MT:MEH-1869:9). Does NOT cover MT:MEH-1870 / MT:MEH-1403 /
 *           MT:MEH-1884:6-7 — see the drift block: the surfaces those rows
 *           describe no longer exist.
 * Related:  app/[locale]/producer/dashboard/edit/OrderWindowEditor.jsx ·
 *           lib/order-window-editor.js (the rules the editor mirrors; imported here
 *           so the expectations derive from the code, not from the doc)
 * History:  MEH-1249 chunk 11e.
 *
 * ─── MEH-1968 three conditions, stated because the rule requires it ────────
 *   1. No backend BEHAVIOUR is asserted — which rows render, what the client
 *      blocks, and what it puts on the wire.
 *   2. `order_window` is a JSONB with a backend validator
 *      (backend/app/schemas/schemas.py `_order_window_validator`) that
 *      lib/order-window-editor.js mirrors by declaration; the PUT contract is the
 *      same one chunks 11c/11d capture.
 *   3. Reaching "three ranges on Sunday" honestly means PUTting to the shared
 *      staging backend CI points at — forbidden (Sapir 13/07).
 *
 * ─── Doc-vs-code drift found, REPORTED and not fixed ───────────────────────
 * D1 · MT:MEH-1870 (8 rows) describes a "שעות פתיחה" editor with "+ טווח נוסף",
 *      a cap of 3 and an overlap rule. That editor does not exist: since
 *      MEH-2142 `opening_hours` rides the primary location and is a single
 *      free-text <TextInput> inside the location form's details
 *      (LocationsEditor.jsx:885). cards.jsx:1126-1133 records the removal:
 *      "HoursCard — the thin wrapper around HoursEditor — stood here", and
 *      lib/hours-serialize.js is "deliberately LEFT in place even though
 *      HoursEditor was its only UI consumer". The only consumer of the
 *      `add_range` copy key is OrderWindowEditor. Rows 3-4 (public strip)
 *      belong to /producer/[id].
 * D2 · MT:MEH-1403 (3 rows) describes a preset toggle «א׳–ה׳ 9:00–18:00» /
 *      «ניקוי השעות». No component renders either string (grep over app/,
 *      components/, messages/). Same removal as D1.
 * D3 · MT:MEH-1884:6-7 describe a grey hint under the hours card's subtitle for
 *      a business that never saved hours. No consumer of that copy exists.
 * D4 · MT:MEH-1869:1 says the second range opens "13:00–15:00" after a
 *      09:00–13:00 range. The rule is lib/order-window-editor.js `nextOrderRange` —
 *      asserted from that function, whatever its duration constant is.
 */

// ── fixtures ───────────────────────────────────────────────────────────────

const IMG = "https://res.cloudinary.com/demo/image/upload/p.jpg";
const PRIMARY_LOC = { id: 1, kind: "branch", is_primary: true, lat: 32.08, lng: 34.78, opening_hours: "א-ה 09:00-17:00" };

const BASE = {
  id: 7,
  name: "מאפיית שקד",
  city: "חיפה",
  phone: "050-1234567",
  primary_contact_method: "whatsapp",
  whatsapp: "050-1234567",
  phone_verified: true,
  has_physical_location: true,
  offers_delivery: false,
  delivery_nationwide: false,
  delivery_areas: [],
  categories: [{ id: 2, name: "לחמים ואפייה" }],
  images: [{ id: 1, url: IMG }],
  products: [{ id: 1, name: "חלה" }],
  short_description: "מאפייה שכונתית",
  description: "מאפייה שכונתית קטנה בלב חיפה",
  locations: [PRIMARY_LOC],
};

type Range = { open: string; close: string };
/** The current array shape: Sunday, one range. */
const ONE_RANGE = { ...BASE, order_window: { sunday: [{ open: "09:00", close: "13:00" }] as Range[] } };
/** The pre-MEH-1869 shape: a bare object, not an array. */
const LEGACY = { ...BASE, order_window: { sunday: { open: "09:00", close: "13:00" } } };

type EditOpts = { profile?: Record<string, unknown>; puts?: Array<Record<string, unknown>> };

async function stubEdit(page: Page, opts: EditOpts = {}): Promise<void> {
  const { profile: p = ONE_RANGE, puts } = opts;
  const status = "approved";
  let lastPut: Record<string, unknown> = {};
  await signInAs(page, "producer");
  await page.route("**/auth/me", (r) =>
    r.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ id: 42, email: "owner@example.com", name: "שקד", role: "producer", producer_id: 7 }) }));
  await page.route("**/favorites**", (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  await page.route("**/producers/me/video", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ live: null, pending: null, pending_at: null, rejection_reason: null, status: "unchecked" }) })); // MEH-339 VideoCard
  await page.route("**/producers/me/social-consent", (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ on: false, source: null, at: null, queued_post: false }) })); // MEH-3326 SocialConsentToggle
  for (const sub of ["products", "locations", "name-change-requests", "kashrut-requests"]) {
    await page.route(`**/producers/me/${sub}**`, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]" }));
  }
  await page.route("**/producers/me/dashboard", (r) =>
    r.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ producer: { id: 7, name: BASE.name, slug: null, status, availability_state: "accepting_orders", vacation_until: null }, stats: {} }) }));
  await page.route("**/producers/me/analytics**", (r) =>
    r.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ profile_views: { total: 0, last_7d: 0 }, whatsapp_clicks: { total: 0, last_7d: 0 }, contact_clicks: { total: 0, last_7d: 0 },
        average_rating: null, total_reviews: 0, conversion_rate: "0%", top_cities: [], follower_count: 0, new_followers_this_week: 0 }) }));
  await page.route("**/producers/me", (r: Route) => {
    if (r.request().method() === "PUT") {
      const body = r.request().postDataJSON() as Record<string, unknown>;
      puts?.push(body);
      lastPut = { ...lastPut, ...body };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...p, status, ...lastPut }) });
    }
    return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...p, status, ...lastPut }) });
  });
}

// MEH-3790: the order window is a section (#order-window) of the one «שעות»
// card; the deep link opens that card and scrolls to the section.
const card = (page: Page) => page.getByTestId("accordion-hours");
const body = (page: Page) => page.locator("#order-window");
const dayToggle = (page: Page, day: string) => body(page).getByRole("checkbox", { name: `${day} — מקבלים הזמנות ביום זה` });
const from = (page: Page, day: string, n: number) => timeField(body(page), `${day} פתיחה ${n}`);
const to = (page: Page, day: string, n: number) => timeField(body(page), `${day} סגירה ${n}`);
const addRange = (page: Page, i: number) => page.getByTestId(`order-window-add-range-${i}`);
const removeBtns = (page: Page) => body(page).locator('[data-testid^="order-window-remove-"]');
const alerts = (page: Page) => body(page).getByRole("alert");
/** Exact alternation — `name: "שמירה"` alone is a substring match blind to other labels (chunk 11d). */
const saveBtn = (page: Page) => body(page).getByRole("button", { name: /^(שמירה|בשמירה…)$/ });
const OVERLAP = "הטווחים צריכים להיות מהמוקדם למאוחר, בלי שעות חופפות";
const SUN = "יום ראשון";

async function openWindow(page: Page): Promise<void> {
  await page.goto("/producer/dashboard/edit#order-window");
  await expect(card(page), "control: #order-window never came on screen — every assertion here is void").toBeVisible({ timeout: 15_000 });
  await expect(body(page)).toBeVisible();
  // MEH-3449: the deep link is still settling (group switch, collapsing
  // sections, smooth scroll) — a click into a moving card can be lost without
  // an error (flows/_layout-settled.ts). The resolver's last navigation
  // puts the card's group in the URL; wait for it, then for quiet.
  await expect(page).toHaveURL(/[?&]group=/);
  await layoutSettled(card(page));
  await expect(dayToggle(page, SUN), "fixture precondition: Sunday is seeded open").toBeChecked();
  await expectTime(from(page, SUN, 1), "09:00");
  await expectTime(to(page, SUN, 1), "13:00");
}

// ── MT:MEH-1869 — several ranges per day ───────────────────────────────────

test.describe("order-window card — several ranges per day", () => {
  // MT:MEH-1869:1 — drift D4: the new range continues from the previous one, per the library rule.
  test("«+ טווח נוסף» adds a second row that starts where the first one ended", async ({ page }) => {
    await stubEdit(page);
    await openWindow(page);
    await expect(removeBtns(page), "a single range has no X").toHaveCount(0);

    await addRange(page, 0).click();
    const expected = nextOrderRange({ from: "09:00", to: "13:00" }) as { from: string; to: string };
    expect(expected, "control: the library must produce a next range for 09:00–13:00").not.toBeNull();
    await expectTime(from(page, SUN, 2), expected.from);
    await expectTime(to(page, SUN, 2), expected.to);
    expect(expected.from).toBe("13:00");
    await expect(alerts(page)).toHaveCount(0);
    await expect(saveBtn(page)).toBeEnabled();
  });

  // MT:MEH-1869:2 — two ranges go on the wire in order, and come back in order after a reload.
  test("two ranges save as an ordered array and re-seed the editor after a reload", async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    await stubEdit(page, { puts });
    await openWindow(page);
    await addRange(page, 0).click();
    await setTime(from(page, SUN, 2), "16:00");
    await setTime(to(page, SUN, 2), "20:00");
    await clickSaveAfterEdit(page, saveBtn(page));
    await expect.poll(() => puts.length, { message: "the PUT never left the browser" }).toBe(1);
    await expect(page.getByTestId("order-window-save-success")).toHaveText("שעות ההזמנה נשמרו");
    expect(puts[0]).toEqual({ order_window: { sunday: [{ open: "09:00", close: "13:00" }, { open: "16:00", close: "20:00" }] }, seen: { order_window: ONE_RANGE.order_window } });

    // MEH-3153: openWindow() is itself a full document load (page.goto), so it is
    // the reload. A page.reload() right before it raced two navigations: on
    // WebKit the reloaded page's in-flight /auth/me was aborted by the goto,
    // and the layout pushed /login over it (MEH-3172).
    await openWindow(page);
    await expectTime(from(page, SUN, 2), "16:00");
    await expectTime(to(page, SUN, 2), "20:00");
    await expect(from(page, SUN, 3)).toHaveCount(0);
  });

  // MT:MEH-1869:3 — the cap, read from the library, then observed in the DOM.
  test("at the cap the add button disappears and every range has an X", async ({ page }) => {
    await stubEdit(page);
    await openWindow(page);
    expect(MAX_ORDER_RANGES_PER_DAY, "control: the cap this test observes").toBe(3);
    // MEH-3434: wait for each new row before the next click. Two back-to-back
    // clicks left only two rows once; with a wait per click a lost click and a
    // re-seed that wipes an added row fail on different lines.
    for (let n = 1; n < MAX_ORDER_RANGES_PER_DAY; n++) {
      // MEH-3449: each click re-renders the card (a new row, and on the first
      // one the unsaved banner); a click into a moving button can be lost
      // silently (flows/_layout-settled.ts).
      await layoutSettled(addRange(page, 0));
      await addRange(page, 0).click();
      await expect(from(page, SUN, n + 1), `row ${n + 1} after click ${n}`).toBeVisible();
    }
    await expect(from(page, SUN, MAX_ORDER_RANGES_PER_DAY)).toBeVisible();
    await expect(addRange(page, 0)).toHaveCount(0);
    await expect(removeBtns(page)).toHaveCount(MAX_ORDER_RANGES_PER_DAY);
  });

  // MT:MEH-1869:4 — removing the middle range keeps the others; a lone range has no X.
  test("the X removes only its own range, and the last range cannot be removed", async ({ page }) => {
    await stubEdit(page);
    await openWindow(page);
    // MEH-3519: each click re-renders the card (a new row; on the first one the
    // unsaved banner too), so the next button moves. Gate every click on a
    // settled layout, as the cap test above does (MEH-3449). Without it the
    // second add-click was lost on CI and row 3 never appeared (line 227).
    await layoutSettled(addRange(page, 0));
    await addRange(page, 0).click();
    await expect(from(page, SUN, 2)).toBeVisible(); // MEH-3434: same double-click shape as the cap test
    await layoutSettled(addRange(page, 0));
    await addRange(page, 0).click();
    await expect(from(page, SUN, 3)).toBeVisible();
    await setTime(from(page, SUN, 3), "18:00");
    await setTime(to(page, SUN, 3), "21:00");

    await layoutSettled(page.getByTestId("order-window-remove-0-1"));
    await page.getByTestId("order-window-remove-0-1").click();
    await expect(from(page, SUN, 3)).toHaveCount(0);
    await expectTime(from(page, SUN, 1), "09:00");
    await expectTime(from(page, SUN, 2), "18:00");
    await expectTime(to(page, SUN, 2), "21:00");

    await layoutSettled(page.getByTestId("order-window-remove-0-1"));
    await page.getByTestId("order-window-remove-0-1").click();
    await expect(from(page, SUN, 2)).toHaveCount(0);
    await expect(removeBtns(page)).toHaveCount(0);
  });

  // MT:MEH-1869:5 — an overlap is named on the row and blocks the save client-side.
  test("an overlapping range shows the overlap message and the save never leaves", async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    await stubEdit(page, { puts });
    await openWindow(page);
    await addRange(page, 0).click();
    await setTime(from(page, SUN, 2), "12:00");
    await expect(alerts(page)).toHaveText([OVERLAP]);

    await clickSaveAfterEdit(page, saveBtn(page));
    // The click surfaces the same reason as the form-level error too — that is the
    // observable proof the handler ran and stopped, before we check the wire. Both
    // alerts are asserted by text, not count: handleSave sets `t(issues[0].reason)`
    // (OrderWindowEditor.jsx:136-140), so a form-level alert carrying any other string
    // — a generic save_error, say — is a different code path and must read red here.
    await expect(alerts(page)).toHaveText([OVERLAP, OVERLAP]);
    expect(puts, "a blocked save must not PUT").toHaveLength(0);
  });

  // MT:MEH-1869:6 — touching ranges are a sequence, not an overlap.
  test("a range that starts exactly when the previous one ends saves without an error", async ({ page }) => {
    const puts: Array<Record<string, unknown>> = [];
    await stubEdit(page, { puts });
    await openWindow(page);
    await addRange(page, 0).click();
    await setTime(from(page, SUN, 2), "13:00");
    await setTime(to(page, SUN, 2), "17:00");
    await expect(alerts(page)).toHaveCount(0);
    await clickSaveAfterEdit(page, saveBtn(page));
    await expect.poll(() => puts.length, { message: "the PUT never left the browser" }).toBe(1);
    expect(puts[0]).toEqual({ order_window: { sunday: [{ open: "09:00", close: "13:00" }, { open: "13:00", close: "17:00" }] }, seen: { order_window: ONE_RANGE.order_window } });
  });

  // MT:MEH-1869:7 — a pre-array record loads as one range, clean and not dirty.
  test("a legacy single-object record opens as one range with nothing to save", async ({ page }) => {
    await stubEdit(page, { profile: LEGACY });
    await openWindow(page);
    await expect(from(page, SUN, 2)).toHaveCount(0);
    await expect(alerts(page)).toHaveCount(0);
    await expect(removeBtns(page)).toHaveCount(0);
    await expect(saveBtn(page), "loading a legacy record must not read as a change").toBeDisabled();
    await expect(page.getByTestId("order-window-empty")).toHaveCount(0);
  });
});
