import { test, expect, type Page } from "../_cloudinary-stub";
import { expectDate } from "../_pick-date";
import { signInAs } from "../_real-session";
import type { Locator, Route } from "@playwright/test";
import { expectTime, timeField } from "../_time-select";
import { hydrated } from "../_hydrated";
import { layoutSettled } from "../_layout-settled";

/**
 * Spec:     manual/dashboard-manage-events
 * Purpose:  MEH-1249 chunk 11l — MANUAL_TESTING «MEH-1405 — ניהול אירועים
 *           וחוויות בדשבורד»: the owner's "my events" and "my experiences"
 *           lists — tags, edit round-trip, cancel/reactivate, delete-with-confirm,
 *           the experience status tags, the live moderation check on edit, and
 *           the single-label address field in both forms.
 * Touches:  no backend. GET /events/mine and /experiences/mine are STATEFUL
 *           arrays: PUT merges into the row, DELETE removes it, so the list a
 *           save returns to reflects what the client sent. POST
 *           /experiences/validate answers APPROVED. The address autocomplete
 *           providers (nominatim.openstreetmap.org, places.googleapis.com) are
 *           fulfilled empty — AddressSearch queries them on mount for any
 *           prefilled value ≥3 chars (AddressSearch.jsx:82-100), and a CI
 *           runner must never depend on either. Default CI target.
 * Does NOT: assert the public /events feed (row 3's "check it is gone from
 *           /events" is the /events page group's), nor the create forms
 *           (/new), nor a real moderation verdict — backend/tests own those.
 * Related:  app/[locale]/producer/dashboard/{events,experiences}/page.js,
 *           …/[id]/edit/page.js, components/EventForm.jsx,
 *           components/ExperienceForm.jsx, components/AddressSearch.jsx.
 * History:  MEH-1249 chunk 11l (creation).
 *
 * ON MOCKING INSIDE flows/ — the three conditions in frontend/e2e/CLAUDE.md
 * (MEH-1968), stated rather than assumed:
 *   1. No assertion is about backend BEHAVIOUR — which rows render, what the
 *      browser sends on each action, how the list reflects a fixed response.
 *   2. The contracts are pinned: EventOut / ExperienceDetailOut (schemas.py),
 *      the validate endpoint's {status, reason, suggestion} verdict.
 *   3. Unmocked, every action here is a WRITE against the shared staging
 *      backend CI points at (e2e.yml:229-233) — Sapir's 13/07 ruling forbids it.
 *
 * MEH-1619 — shown discriminating (table in the PR body): three surgical
 * breaks, each red exactly one test here, the rest green.
 */

const future = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const EV_A = "11111111-1111-4111-8111-111111111111";
const EV_B = "22222222-2222-4222-8222-222222222222";
const EX = {
  approved: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  pending: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  rejected: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  changes: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};

/** EventOut (schemas.py) — the shape /events/mine and /events/{id} return. */
const eventRow = (over: Record<string, unknown>) => ({
  id: EV_A, producer_id: "77777777-7777-4777-8777-777777777777", producer_name: "מאפיית שקד",
  title: "יום פתוח במאפייה", description: "בואו לראות איך נאפה הלחם, עם טעימות לכל המשפחה.",
  event_date: future(14), event_time: "18:00:00", location: "בחווה שלנו", city: "חיפה", lat: null, lng: null,
  image_url: null, category: "market", price: 0, max_participants: 20, registration_url: null, is_active: true,
  created_at: "2026-09-01T10:00:00Z", ...over,
});

/** ExperienceDetailOut (schemas.py). */
const experienceRow = (over: Record<string, unknown>) => ({
  id: EX.approved, title: "סדנת מחמצת ביתית", description: "שלוש שעות של לישה, קיפול ואפייה — חוזרים הביתה עם מחמצת חיה.",
  image_url: null, category: "cooking", event_date: future(21), event_time: "10:00:00", duration_minutes: 180,
  location_type: "home", city: "חיפה", max_participants: 8, participants_count: 0, spots_left: 8, price_per_person: 120,
  is_recurring: false, recurring_schedule: null, status: "approved",
  // The server names the host's business while it is public; a save then says «מופיעה באתר» (lib/experience-toast.js).
  host: { name: "מאפיית שקד", producer_id: "77777777-7777-4777-8777-777777777777" }, created_at: "2026-09-01T10:00:00Z",
  address: "רחוב הגפן 3", requirements: null, lat: null, lng: null, is_active: true,
  moderation_status: null, moderation_reason: null, moderation_suggestion: null, admin_feedback: null, rejection_reason: null, ...over,
});

type Rec = { method: string; url: string; body: unknown };
type Row = Record<string, unknown> & { id: string };

/**
 * Seeds a producer session and both manage lists. `events` / `experiences` are
 * the "server's" tables: PUT merges, DELETE removes, GET answers from them.
 */
async function stubManage(page: Page, events: Row[], experiences: Row[], writes: Rec[] = []) {
  const json = (r: Route, s: number, b: unknown) =>
    r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
  await signInAs(page, "producer");
  await page.route("**/auth/me", (r) => json(r, 200, { id: 42, email: "owner@example.com", name: "שקד", role: "producer", producer_id: 7 }));
  await page.route("**/favorites**", (r) => json(r, 200, []));
  // MEH-3316: the dashboard layout asks whether on-site ordering is on (lib/use-orders-tab.js).
  // 404 = off, the server's answer while PRODUCT_ORDERS_ENABLED is false: no «הזמנות» tab.
  await page.route("**/producers/me/order-settings", (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "Not Found" }) }),
  );
  // The tools tab's share kit (components/producer/FeedPostCanvas.jsx) reads the
  // business's products on mount; unstubbed, the fake token draws a 401 and api.js
  // ends the session (seen locally: the click landed on /login).
  await page.route((u) => /\/api\/producers\/me\/products\/?$/.test(u.pathname), (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: "[]" }),
  );
  // The tools page renders its quick links only after this read (tools/page.js:55-58).
  await page.route("**/producers/me/dashboard", (r) =>
    json(r, 200, { producer: { id: 7, name: "מאפיית שקד", slug: "shaked", status: "approved", availability_state: "accepting_orders", vacation_until: null }, stats: {} }));
  // An approved business also gets the «בקשו ביקורת מלקוחות» card on the tools
  // tab (RequestReviewCard), which reads this on mount. Left unstubbed it hits
  // the real backend with the fake token → 401 → failed refresh → api.js
  // expires the session, and the next page renders for nobody.
  // MEH-3221: the reviews read takes an optional login; a fake token draws a 401.
  await page.route("**/producers/*/reviews**", (r) =>
    json(r, 200, { reviews: [], total: 0, page: 1, pages: 0, rating_counts: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 } }));
  await page.route("**/producers/me/review-link", (r) =>
    json(r, 200, { url: "https://mehamakor.co.il/p/shaked?rt=e2e-review-invite" }));
  // The event/experience forms' «איך נרשמים?» field (RegistrationMethodField,
  // MEH-2766) reads the business's phone once, to know whether WhatsApp/phone
  // are offered. Unstubbed it hits the real backend with the fake token → 401
  // → failed refresh → the session expires mid-test and the form page turns
  // into /login (seen on the edit-experience test, 08/11).
  await page.route("**/producers/me", (r) =>
    json(r, 200, { id: 7, name: "מאפיית שקד", slug: "shaked", status: "approved", phone: "0501234567" }));
  // MEH-2932: EventForm reads the business's saved selling points on mount, to
  // offer them instead of making her retype an address. The pattern above is
  // exact — `**/producers/me` does NOT match `/producers/me/locations` — so
  // without this the call reaches the real backend with the fake token and
  // takes the 401 → failed refresh → session-expired path the comment above
  // describes, and the edit form renders for nobody.
  //
  // An empty list is the right stub here: it is the 0-saved-locations state,
  // in which the form looks exactly as these cases were written against. A
  // non-empty list would add a radio group above «מיקום ספציפי» and change
  // what this file is asserting.
  await page.route("**/producers/me/locations", (r) => json(r, 200, []));
  // The address providers — never reached from a test.
  await page.route("https://nominatim.openstreetmap.org/**", (r) => json(r, 200, []));
  await page.route("https://places.googleapis.com/**", (r) => json(r, 200, {}));

  const table = (kind: "events" | "experiences", rows: Row[]) => async () => {
    await page.route(`**/${kind}/mine`, (r) => json(r, 200, rows));
    for (const row of [...rows]) {
      await page.route(`**/${kind}/${row.id}`, (r: Route) => {
        const m = r.request().method();
        const i = rows.findIndex((x) => x.id === row.id);
        if (m === "GET") return i >= 0 ? json(r, 200, rows[i]) : json(r, 404, { detail: "not found" });
        const body = m === "DELETE" ? null : (r.request().postDataJSON() as Record<string, unknown>);
        writes.push({ method: m, url: `/${kind}/${row.id}`, body });
        if (m === "PUT") { rows[i] = { ...rows[i], ...body }; return json(r, 200, rows[i]); }
        if (m === "DELETE") { rows.splice(i, 1); return r.fulfill({ status: 204, body: "" }); }
        return r.fallback();
      });
    }
  };
  await table("events", events)();
  await table("experiences", experiences)();
  await page.route("**/experiences/validate", (r: Route) => {
    writes.push({ method: "POST", url: "/experiences/validate", body: r.request().postDataJSON() });
    return json(r, 200, { status: "APPROVED", reason: null, suggestion: null });
  });
}

const row = (page: Page, title: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { level: 2, name: title }) });

/** What ended or was cancelled sits in a closed section at the end of the list. */
async function openEnded(page: Page) {
  const section = page.getByTestId("ended-section");
  await hydrated(section.locator("summary"), "the ended section");
  await section.locator("summary").click();
  await expect(section).toHaveAttribute("open", "");
}

// MEH-4467: «ביטול» / «הפעלה» and «מחיקה» sit in each row's ⋮ (a portalled menu).
const menu = (r: Locator, title: string) => r.getByRole("button", { name: `אפשרויות עבור: ${title}` });
// 13/12 (run 49080524521 + PRs 6444/6446, mobile; reproduced locally 3 of
// 20): the menu still closed. A probe at the empty read found no menu, focus
// on <body> (so not Escape) and the page scrolled: the close was the
// scroll handler. The scroll came from the click itself: when the ⋮ is not
// clear of the sticky header, Playwright scrolls before clicking, and the
// browser fires that scroll event a frame later, after the menu opened and
// started listening. So the ⋮ is put in the middle of the screen first, and
// the row is let settle, so the click has nothing to scroll.
async function clickNeedsNoScroll(trigger: Locator) {
  await trigger.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await layoutSettled(trigger);
}
async function pick(page: Page, r: Locator, title: string, item: string) {
  await hydrated(menu(r, title), `⋮ of ${title}`);
  await clickNeedsNoScroll(menu(r, title));
  await menu(r, title).click();
  await page.getByRole("menuitem", { name: item }).click();
}
async function menuItems(page: Page, r: Locator, title: string) {
  // A click before React owns the ⋮ button does nothing: the first attempt of
  // the train-11 run (12/12, mobile) waited 20 s for a menu that never opened,
  // and the retry passed in 2.7 s. Wait for hydration first (MEH-4176 helper).
  await hydrated(menu(r, title), `⋮ of ${title}`);
  // v1.5.47 (12/12, dd34ad4, mobile): the menu opened and was gone before its
  // items were read. AdminRowMenu closes on ANY scroll (MEH-1251), and the
  // click's own scroll-into-view of a lower row was still settling when the
  // panel mounted. Wait until the row stops moving (MEH-3449 helper), and if a
  // late scroll still closes it, open it again rather than read an empty menu.
  await clickNeedsNoScroll(menu(r, title));
  const panel = page.getByRole("menu");
  let names: string[] = [];
  await expect(async () => {
    if (!(await panel.isVisible())) await menu(r, title).click();
    await expect(panel.getByRole("menuitem").first()).toBeVisible({ timeout: 2_000 });
    names = await panel.getByRole("menuitem").allTextContents();
    // Train 12 / #6463 (13/12, mobile): the panel closed between the visible
    // check and the read, so the read came back []. An empty read is a closed
    // menu, not an answer: open it again.
    expect(names, `menu items of ${title}`).not.toHaveLength(0);
  }).toPass({ timeout: 20_000 });
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  return names;
}

// ── MT:MEH-1405:1-4 — my events ─────────────────────────────────────────────

test.describe("my events", () => {
  const A = () => eventRow({});
  const B = () => eventRow({ id: EV_B, title: "סדנת מחמצת", category: "tasting", is_active: false });

  // MT:MEH-1405:1 — reachable from the tools card («אירועים», MEH-3669); cancelled events stay listed, tagged.
  test("the tools card leads to «האירועים שלי», and the list shows active and cancelled events with their tags", async ({ page }) => {
    await stubManage(page, [A(), B()], []);
    await page.goto("/producer/dashboard/tools");
    // MEH-3669: «האירועים שלי» sits inside the «אירועים» card, which opens in place.
    await page.getByTestId("tool-group-events").getByRole("button").click();
    await page.getByRole("link", { name: /האירועים שלי/ }).click();
    await expect(page).toHaveURL(/\/producer\/dashboard\/events$/);
    await expect(page.getByRole("heading", { level: 1, name: "האירועים שלי" })).toBeVisible();
    await expect(row(page, "יום פתוח במאפייה")).toBeVisible();
    await expect(row(page, "יום פתוח במאפייה").getByText("פעיל", { exact: true })).toBeVisible();
    // The cancelled one is folded away until the section is opened.
    await expect(row(page, "סדנת מחמצת")).toHaveCount(0);
    await openEnded(page);
    await expect(row(page, "סדנת מחמצת")).toBeVisible();
    await expect(row(page, "סדנת מחמצת").getByText("מבוטל", { exact: true })).toBeVisible();
  });

  // MT:MEH-1405:2 — edit: same form, prefilled; a title change saves and shows on the list.
  test("editing an event opens the form prefilled, and saving a new title returns to the list showing it", async ({ page }) => {
    const writes: Rec[] = [];
    await stubManage(page, [A()], [], writes);
    await page.goto("/producer/dashboard/events");
    await row(page, "יום פתוח במאפייה").getByRole("link", { name: "עריכה" }).click();
    await expect(page).toHaveURL(new RegExp(`/producer/dashboard/events/${EV_A}/edit$`));
    await expect(page.getByRole("heading", { level: 1, name: "עריכת אירוע" })).toBeVisible();
    await expect(page.getByLabel(/^כותרת/)).toHaveValue("יום פתוח במאפייה");
    await expect(page.getByLabel(/^תיאור/)).toHaveValue("בואו לראות איך נאפה הלחם, עם טעימות לכל המשפחה.");
    await expectDate(page.getByLabel(/^תאריך/), A().event_date as string);
    await expectTime(timeField(page, /^שעת התחלה/), "18:00");
    await expect(page.getByLabel("מיקום ספציפי", { exact: true })).toHaveValue("בחווה שלנו");
    await expect(page.getByLabel(/^עיר/)).toHaveValue("חיפה");
    // The category field shows the Hebrew label, not the key (events.categories.market).
    await expect(page.getByLabel(/^קטגוריה/)).toHaveValue("שוק");
    await expect(page.getByLabel(/^מחיר \(/)).toHaveValue("0");
    await expect(page.getByLabel(/^מקסימום משתתפ/)).toHaveValue("20");

    await page.getByLabel(/^כותרת/).fill("יום פתוח במאפייה — מהדורת חורף");
    await page.getByRole("button", { name: "שמירה" }).click();
    await expect(page).toHaveURL(/\/producer\/dashboard\/events$/);
    await expect(row(page, "יום פתוח במאפייה — מהדורת חורף")).toBeVisible();
    const put = writes.find((w) => w.method === "PUT");
    expect(put?.url).toBe(`/events/${EV_A}`);
    expect((put?.body as Record<string, unknown>).title).toBe("יום פתוח במאפייה — מהדורת חורף");
  });

  // MT:MEH-1405:3 — cancel asks, then flips tag + button at once; reactivate flips back. Each is one PUT of is_active.
  test("cancelling flips the tag to «מבוטל» and the button to «הפעלה», and reactivating flips both back", async ({ page }) => {
    const writes: Rec[] = [];
    await stubManage(page, [A()], [], writes);
    await page.goto("/producer/dashboard/events");
    const r = row(page, "יום פתוח במאפייה");
    await pick(page, r, "יום פתוח במאפייה", "ביטול");
    // MEH-4467: a cancel mails everyone who signed up, so it asks first.
    await expect(page.getByTestId("ask-first")).toContainText("יום פתוח במאפייה");
    expect(writes, "nothing is sent before the answer").toHaveLength(0);
    await page.getByTestId("ask-first-confirm").click();
    await expect(r.getByText("מבוטל", { exact: true })).toBeVisible();
    expect(await menuItems(page, r, "יום פתוח במאפייה")).toEqual(["שכפול", "הפעלה", "מחיקה"]);
    await pick(page, r, "יום פתוח במאפייה", "הפעלה");
    await expect(r.getByText("פעיל", { exact: true })).toBeVisible();
    expect(await menuItems(page, r, "יום פתוח במאפייה")).toEqual(["שכפול", "ביטול", "מחיקה"]);
    // MEH-2323: the page flips the tag OPTIMISTICALLY (events/page.js:55-59),
    // before the PUT is sent, so the tag above can be visible while the second
    // PUT is still in flight. Poll the recorded writes instead of reading them
    // once (mobile flake on PR run 43207117175).
    await expect
      .poll(() => writes.map((w) => [w.method, w.body]))
      .toEqual([["PUT", { is_active: false }], ["PUT", { is_active: true }]]);
  });

  // MT:MEH-1405:4 — nobody signed up, so delete does not ask: «ביטול המחיקה» keeps the row and sends nothing; without it the DELETE leaves (MEH-4467).
  test("delete can be undone — «ביטול המחיקה» brings the row back and sends nothing; deleting again DELETEs once the toast closes", async ({ page }) => {
    const writes: Rec[] = [];
    await stubManage(page, [A(), B()], [], writes);
    await page.goto("/producer/dashboard/events");
    const r = row(page, "סדנת מחמצת");
    await openEnded(page);
    await expect(r).toBeVisible();

    await pick(page, r, "סדנת מחמצת", "מחיקה");
    await expect(r).toHaveCount(0);
    await expect(page.getByTestId("ask-first")).toHaveCount(0);
    await page.getByTestId("toast-action").click();
    await expect(r).toBeVisible();
    expect(writes, "undoing must send nothing").toHaveLength(0);

    await pick(page, r, "סדנת מחמצת", "מחיקה");
    await expect(r).toHaveCount(0);
    await expect(row(page, "יום פתוח במאפייה")).toBeVisible();
    // The request leaves when the toast closes (8 s).
    await expect.poll(() => writes.map((w) => [w.method, w.url]), { timeout: 15_000 }).toEqual([["DELETE", `/events/${EV_B}`]]);
  });
});

// ── MT:MEH-1405:5-6 — my experiences ────────────────────────────────────────

test.describe("my experiences", () => {
  const four = () => [
    experienceRow({}),
    experienceRow({ id: EX.pending, title: "סיור שוק בשישי", status: "pending" }),
    experienceRow({ id: EX.rejected, title: "ערב יין וגבינות", status: "rejected" }),
    experienceRow({ id: EX.changes, title: "קטיף זיתים משפחתי", status: "changes_requested" }),
  ];

  // MT:MEH-1405:5 — four status tags; edit + delete on every row. Live drift: APPROVED rows DO carry the cancel toggle (MEH-1419).
  test("the experiences list shows the four status tags with edit + delete on every row — and a cancel toggle only on the approved one", async ({ page }) => {
    await stubManage(page, [], four());
    await page.goto("/producer/dashboard/experiences");
    await expect(page.getByRole("heading", { level: 1, name: "הסדנאות והחוויות שלי" })).toBeVisible();
    for (const [title, tag] of [["סדנת מחמצת ביתית", "מאושרת"], ["סיור שוק בשישי", "בבדיקה"], ["ערב יין וגבינות", "נדחתה"], ["קטיף זיתים משפחתי", "נדרשים תיקונים"]] as const) {
      const r = row(page, title);
      await expect(r.getByText(tag, { exact: true })).toBeVisible();
      await expect(r.getByRole("link", { name: "עריכה" })).toBeVisible();
      expect(await menuItems(page, r, title), title).toEqual(
        // The doc says "no cancel toggle"; the code offers it on APPROVED rows only (experiences/page.js).
        title === "סדנת מחמצת ביתית" ? ["שכפול", "ביטול", "מחיקה"] : ["שכפול", "מחיקה"],
      );
    }
  });

  // MT:MEH-1405:6 — edit: prefilled incl. the address; the live moderation check fires; save returns to the list.
  test("editing an experience opens the form prefilled including the address, the live moderation check fires, and saving returns to the list", async ({ page }) => {
    const writes: Rec[] = [];
    await stubManage(page, [], four(), writes);
    await page.goto("/producer/dashboard/experiences");
    await row(page, "סדנת מחמצת ביתית").getByRole("link", { name: "עריכה" }).click();
    await expect(page).toHaveURL(new RegExp(`/producer/dashboard/experiences/${EX.approved}/edit$`));
    await expect(page.getByRole("heading", { level: 1, name: "עריכת סדנה או חוויה" })).toBeVisible();
    await expect(page.getByLabel(/^שם הסדנה או החוויה/)).toHaveValue("סדנת מחמצת ביתית");
    await expect(page.getByLabel(/^כתובת/)).toHaveValue("רחוב הגפן 3");
    await expect(page.getByLabel(/^עיר/)).toHaveValue("חיפה");
    // The debounced check (1.5 s) re-validates the prefilled content.
    await expect.poll(() => writes.filter((w) => w.url === "/experiences/validate").length, { timeout: 8_000, message: "the live moderation check never fired" }).toBeGreaterThan(0);

    await page.getByLabel(/^שם הסדנה או החוויה/).fill("סדנת מחמצת ביתית — סבב חורף");
    await page.getByRole("button", { name: "שמירה" }).click();
    // MEH-4150: the stub answers the PUT with the row still `approved`, as the
    // server does when the AI really approves an edit — so the «פורסמה» toast.
    await expect(page.getByText("הסדנה או החוויה פורסמה ומופיעה באתר")).toBeVisible();
    await expect(page).toHaveURL(/\/producer\/dashboard\/experiences$/);
    await expect(row(page, "סדנת מחמצת ביתית — סבב חורף")).toBeVisible();
    const put = writes.find((w) => w.method === "PUT");
    expect(put?.url).toBe(`/experiences/${EX.approved}`);
    expect((put?.body as Record<string, unknown>).address).toBe("רחוב הגפן 3");
  });
});

// ── MT:MEH-1405:7 — one label for the address field, in both forms ──────────

test("the address field carries exactly one label in both forms — one accessible name, no sr-only twin", async ({ page }) => {
  await stubManage(page, [eventRow({})], [experienceRow({})]);
  await page.goto(`/producer/dashboard/events/${EV_A}/edit`);
  const evField = page.getByRole("combobox", { name: "מיקום ספציפי" });
  await expect(evField).toHaveCount(1);
  await expect(page.getByText("מיקום ספציפי", { exact: true })).toHaveCount(1);
  // The name must be EXACTLY the visible label — a second (sr-only) label would concatenate into it.
  expect(await evField.evaluate((el) => (el as HTMLInputElement).labels?.length)).toBe(1);

  await page.goto(`/producer/dashboard/experiences/${EX.approved}/edit`);
  const exField = page.getByRole("combobox", { name: "כתובת מדויקת" });
  await expect(exField).toHaveCount(1);
  await expect(page.getByText("כתובת מדויקת", { exact: true })).toHaveCount(1);
  expect(await exField.evaluate((el) => (el as HTMLInputElement).labels?.length)).toBe(1);
});
