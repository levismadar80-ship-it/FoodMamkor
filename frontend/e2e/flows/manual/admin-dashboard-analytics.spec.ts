import { test, expect, type Locator, type Page } from "../_cloudinary-stub";
import { openAdminNav } from "../_admin-nav";
import { signInAs } from "../_real-session";
import type { Route } from "@playwright/test";
import { pickDate, expectDate } from "../_pick-date";
import { formatDate } from "../../../lib/format-date.js";

/**
 * Spec:     manual/admin-dashboard-analytics — MEH-1249 chunk 12g
 * Purpose:  Convert the CONVERT-verdict rows of the «Analytics — Producer +
 *           Admin dashboards» section (no card id — the heading is mapped to
 *           the marker ANALYTICS, like SWEEP1607 in chunk 11h):
 *             MT:ANALYTICS:19-22   /admin — WAS stat cards, alerts, the DAU chart,
 *                                  top cities, the server-health panel. MEH-2359
 *                                  (26/10) replaced the page with «מה מחכה לטיפול»
 *                                  — the pending businesses + the busy queues;
 *                                  the block now asserts THAT (MT:MEH-2359:1-2,
 *                                  :5-6 in MANUAL_TESTING.md).
 *             MT:ANALYTICS:25, :26 /admin/settings — the vacation-mode toggle
 *             MT:ANALYTICS:28, :29 /admin/producers — the AI risk badge + tooltip
 *             MT:ANALYTICS:44-47   the sidebar pill — since MEH-2359 it is the
 *                                  pending-BUSINESSES count on «בתי עסק», not
 *                                  the moderation aggregate
 * Touches:  NO backend. `/admin/dashboard` is answered from a fixture the
 *           layout and the page both read; `/admin/settings/vacation` is a
 *           per-test store the POST mutates and the reload reads back; the
 *           queue list is the 12a/12d inventory. Session via addInitScript.
 *           Default CI target, no DEMO_* fixture, no storageState.
 * Does NOT: assert what the backend AGGREGATES — not DAU from
 *           users.last_active_at, not top cities over producer_page_views, not
 *           the in-memory health sampler, not the Anthropic risk call. Those are
 *           backend tests; a real vacation toggle is a write against the
 *           RAILWAY STAGING backend the storageState specs share
 *           (.github/workflows/e2e.yml:229-233), forbidden 13/07.
 * Related:  app/[locale]/admin/page.js · app/[locale]/admin/AdminLayoutClient.jsx
 *           (badgeCountFor :228) · app/[locale]/admin/settings/page.js
 *           (saveVacation :105) · app/[locale]/admin/producers/AdminProducersTable.jsx
 *           (RiskBadge :123) · manual/admin-settings-licence-actions.spec.ts
 *           (12c — the other settings blocks) · manual/admin-recipes-kebab.spec.ts
 *           (12d — the pill on /admin/recipes).
 * History:  MEH-1249 chunk 12g.
 *
 * ─── The route interception, against the MEH-1968 three conditions ────────
 *
 *   1. No backend BEHAVIOUR is asserted — every test asks what the page renders
 *      from a fixed /admin/dashboard payload, which body the vacation save
 *      sends, and which badge a fixed risk_score earns.
 *   2. The contracts are pinned: the dashboard payload keys the page reads
 *      (page.js `stats`; admin/queues.js the per-queue
 *      keys), GET /admin/approvals (lib/api-responses-approvals.js), VacationSettings in/out (settings/page.js:111-118),
 *      ProducerAdminOut.risk_score / risk_reasoning (AdminProducersTable.jsx:477).
 *   3. The unmocked alternative needs 30 days of real DAU, real page views in
 *      ten cities, a fresh signup scored by Anthropic, and a vacation flag
 *      flipped on shared staging.
 *
 * The 404 catch-all on /api/* (chunk 12e) is kept.
 *
 * ─── Doc-vs-code drift found, REPORTED and not fixed ───────────────────────
 *
 * D1-D3 (12g) described the pre-MEH-2359 dashboard — two alert cards vs the
 * four MT:ANALYTICS:44 listed, "2 charts", the Markdown-asterisk footnote.
 * That page is gone (stat cards, charts, DAU, top cities, server health all
 * left /admin; growth + cities live on /admin/analytics), so the rows are
 * asserted against the MEH-2359 shape and the ANALYTICS:19-22/44-47 rows in
 * MANUAL_TESTING.md are flagged for the docs backfill as superseded.
 *
 * ─── Rows this chunk does NOT convert ──────────────────────────────────────
 *
 * 1-7 (tracking rows in producer_page_views / the rate limiter), 23-24 (bot
 * traffic, a Railway redeploy), 27 (the 422 model_validator), 30-32 (curl +
 * env toggles), 33-42 (Meta webhook, watchdog, psql), 43 (data creation),
 * 48-49 (SQL privacy invariant) are backend / infra rows. 8-18 describe the
 * April-2026 /producer/dashboard (6 stat cards, 3 quick links) — an OWNER
 * surface in an admin-mapped section whose current shape chunk 11a covers via
 * card 964; flagged for the docs backfill as a re-homing candidate.
 */

// ── fixtures ───────────────────────────────────────────────────────────────

const ADMIN = { id: 1, email: "admin@example.com", name: "מנהלת", role: "admin" };

const DAYS = Array.from({ length: 30 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 7, 7 + i)); // 2026-08-07 … 2026-09-05
  return d.toISOString().slice(0, 10);
});
const DAU = DAYS.map((date, i) => ({ date, count: (i * 7) % 11 }));
const TOP_CITIES = ["תל אביב-יפו", "חיפה", "ירושלים", "באר שבע", "נתניה", "פתח תקווה", "ראשון לציון", "אשדוד", "רחובות", "הרצליה"].map((city, i) => ({ city, count: 100 - i * 9 }));

type Stats = Record<string, number>;
type Dashboard = {
  stats: Stats;
  recent_activity: unknown[];
  monthly_producers: { month: string; producers: number }[];
  pending_producers: { id: number; name: string; city: string | null }[];
  daily_active_users: { date: string; count: number }[];
  top_cities: { city: string; count: number }[];
  server_health: { sample_count: number; response_time_avg_ms: number; requests_per_minute: number } | null;
};
function dashboard(over: Partial<Omit<Dashboard, "stats">> & { stats?: Partial<Stats> } = {}): Dashboard {
  return {
    stats: {
      total_producers: 42,
      pending_producers: 1,
      total_users: 310,
      total_group_buys: 0,
      open_reports: 1,
      new_users_this_week: 12,
      new_producers_this_week: 3,
      total_events: 5,
      total_experiences: 8,
      pending_moderation_count: 4,
      pending_kashrut_requests: 0,
      pending_packaging_stamps: 0,
      requests_awaiting_answer: 0,
      whatsapp_awaiting_answer: 0,
      pending_category_requests: 0,
      pending_name_change_requests: 0,
      pending_videos: 0,
      pending_testimonials: 0, // MEH-4271: a missing count shows the queue (visibleQueues)
      undelivered_whatsapp_7d: 0,
      experiences_awaiting_review: 0,
      recipes_awaiting_review: 0,
      ...(over.stats ?? {}),
    },
    recent_activity: over.recent_activity ?? [],
    monthly_producers: over.monthly_producers ?? [
      { month: "2026-04", producers: 2 }, { month: "2026-05", producers: 4 }, { month: "2026-06", producers: 3 },
      { month: "2026-07", producers: 6 }, { month: "2026-08", producers: 5 }, { month: "2026-09", producers: 1 },
    ],
    pending_producers: over.pending_producers ?? [{ id: 501, name: "עסק ממתין", city: "חיפה" }],
    daily_active_users: over.daily_active_users ?? DAU,
    top_cities: over.top_cities ?? TOP_CITIES,
    server_health: over.server_health === undefined
      ? { sample_count: 120, response_time_avg_ms: 42, requests_per_minute: 7 }
      : over.server_health,
  };
}

type Approval = Record<string, unknown> & { kind: string };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function approval(kind: string, n: number, name: string, over: Record<string, unknown> = {}): Approval {
  return {
    key: `${kind}:${n}`, kind, id: uuid(n), why: kind, waiting_since: "2026-09-01T08:00:00Z",
    business: { id: uuid(n), name, slug: null, status: kind === "business" ? "pending" : "approved", city: "חיפה" },
    ...over,
  };
}
const NEW_BUSINESS = approval("business", 501, "עסק ממתין", { new_business: { description: "ירקות", products: 1 } });
const NAME_CHANGE = approval("name", 502, "חוות האגס", { name: { current: "חוות האגס", requested: "האגס" } });

type Row = Record<string, unknown> & { id: number; name: string; status: string };
function row(over: Partial<Row> = {}): Row {
  return {
    id: 501, name: "עסק לבדיקה", city: "חיפה", status: "pending", slug: null, ambassador: false,
    business_days_waiting: 1, submitted_for_review_at: "2026-09-01T08:00:00Z", created_at: "2026-08-30T08:00:00Z",
    images: [], categories: [{ id: 2, name: "פירות וירקות" }], phone: "050-1234567", has_physical_location: true,
    offers_delivery: false, delivery_nationwide: false, delivery_areas: [], short_description: "ירקות", description: "ירקות טריים.",
    instagram: null, requested_changes: null, changes_requested_at: null, risk_score: null, risk_reasoning: null,
    verification_tier: null, license_pending: false, referral_source: null,
    ...over,
  };
}

type Rec = { method: string; url: string; body: unknown };
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
/** Records the write and returns its parsed body. The prefix is cut at the FIRST "/api". */
const rec = (r: Route, writes?: Rec[]): unknown => {
  const req = r.request();
  let body: unknown = null;
  try { body = req.postDataJSON(); } catch { body = req.postData(); }
  const pathname = new URL(req.url()).pathname;
  const at = pathname.indexOf("/api");
  if (at < 0) throw new Error(`rec(): no /api segment in ${pathname}`);
  writes?.push({ method: req.method(), url: pathname.slice(at + "/api".length), body });
  return body;
};

type StubOpts = {
  dashboard?: Dashboard;
  /** What GET /admin/approvals lists: the home's card, and the «להתחיל» screen. */
  approvals?: Approval[];
  rows?: Row[];
  writes?: Rec[];
  vacation?: { active: boolean; return_date: string | null };
  /** Status the vacation POST answers with. */
  vacationStatus?: number;
  /** Status GET /admin/dashboard answers with — 500 exercises the fail-visible nav (MEH-2096). */
  dashboardStatus?: number;
};
type Stub = { unstubbed: string[]; dashboardCalls: () => number; setDashboard: (d: Dashboard) => void };

async function stubAdmin(page: Page, opts: StubOpts = {}): Promise<Stub> {
  let dash = opts.dashboard ?? dashboard();
  let vacation = opts.vacation ?? { active: false, return_date: null };
  const { rows = [], approvals = [NEW_BUSINESS], writes, vacationStatus = 200, dashboardStatus = 200 } = opts;
  const unstubbed: string[] = [];
  let dashboardCalls = 0;

  await signInAs(page, "admin");
  await page.addInitScript(() => {
    localStorage.setItem("cookieConsent", "essential");
  });
  await page.route((u) => /\/api\//.test(u.pathname), (r) => {
    unstubbed.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`);
    return json(r, { detail: "unstubbed" }, 404);
  });
  await page.route("**/auth/me", (r) => json(r, ADMIN));
  // MEH-2952: the admin list and edit screen read the «עסק בדיקה» ids; unstubbed it hits the
  // real backend, whose 401 sends this fake-auth session to /login mid-click.
  await page.route("**/admin/test-businesses", (r) => json(r, { producer_ids: [] }));
  // MEH-3305: /admin/settings renders <PasskeySettings>, which reads the admin's own passkeys.
  await page.route((u) => /\/api\/auth\/passkey\/?$/.test(u.pathname), (r) =>
    json(r, { enabled: false, passkeys: [], recovery_codes_left: 0, has_password: true }),
  );
  await page.route("**/users/me/favorites", (r) => json(r, []));
  // MEH-3524: the home lists licences about to lapse; analytics, the rescue pilot (off → 404).
  await page.route("**/admin/license-expiry-reminders", (r) => json(r, { window_days: 30, total: 0, rows: [] }));
  await page.route("**/admin/rescue/metrics**", (r) => json(r, { detail: "לא נמצא" }, 404));
  // MEH-3698: the account menu asks one read whether «ההזמנות שלי» has anything.
  await page.route("**/users/me/orders/any", (r) => json(r, { any: false }));
  await page.route("**/experiences/count", (r) => json(r, { count: 0 }));
  // MEH-2369: the footer's «אירועים» link is gated on this public feed (use-events-nav-gate).
  await page.route((u) => /\/api\/events\/upcoming\/?$/.test(u.pathname), (r) => json(r, []));
  // MEH-2858 / MEH-2859: the footer's «קבוצות רכישה» / «סלי הפתעה» links and the header's «מה קורה»
  // link are gated on these two public feeds (lib/use-hub-nav-gate.js). Empty, so the links end hidden (MEH-4060: the server may draw them first; the pinned read then removes them).
  await page.route((u) => /\/api\/group-buys\/?$/.test(u.pathname), (r) => json(r, []));
  await page.route((u) => /\/api\/rescue\/offers\/?$/.test(u.pathname), (r) => json(r, []));
  await page.route("**/categories", (r) => json(r, [{ id: 2, name: "פירות וירקות", slug: "veg" }]));
  await page.route(/\/api\/admin\/approvals$/, (r) => json(r, { total: approvals.length, items: approvals }));
  await page.route("**/admin/dashboard", (r) => {
    dashboardCalls += 1;
    return dashboardStatus === 200 ? json(r, dash) : json(r, { detail: "boom" }, dashboardStatus);
  });
  // The queue — the 12a inventory.
  // Pathname predicate, not a glob: the settings page asks for ?include_inactive=true (the 12c lesson).
  await page.route((u) => /\/api\/admin\/checklist-items\/?$/.test(u.pathname), (r) => json(r, []));
  await page.route("**/admin/producers/rejection-presets", (r) => json(r, []));
  await page.route("**/admin/producers/*/review-checks", (r) => json(r, { checks: [] }));
  await page.route((u) => /\/api\/admin\/producers\/?$/.test(u.pathname), (r) => json(r, rows));
  // Settings — the 12c inventory + the vacation store.
  await page.route((u) => /\/api\/admin\/settings\/?$/.test(u.pathname), (r) =>
    json(r, { holiday_override_enabled: "false", holiday_override_key: "", friday_mode_override: "false", vacation_mode_active: String(vacation.active), vacation_return_date: vacation.return_date ?? "" }),
  );
  await page.route((u) => /\/api\/admin\/settings\/vacation$/.test(u.pathname), (r) => {
    if (r.request().method() === "POST") {
      const body = rec(r, writes) as { active: boolean; return_date: string | null };
      if (vacationStatus !== 200) return json(r, { detail: "boom" }, vacationStatus);
      vacation = { active: body.active, return_date: body.active ? body.return_date : null };
    }
    return json(r, vacation);
  });

  return { unstubbed, dashboardCalls: () => dashboardCalls, setDashboard: (d) => { dash = d; } };
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto("/he/admin");
  await expect(page.getByRole("heading", { name: "מה מחכה לטיפול" }), "control: the home never rendered").toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("admin-home-pending"), "control: the pending panel never rendered").toBeVisible({ timeout: 15_000 });
}
/** The two MEH-2359 home panels. */
const pendingPanel = (page: Page) => page.getByTestId("admin-home-pending");
const queuesPanel = (page: Page) => page.getByTestId("admin-home-queues");
/** The one «עוד» disclosure — desktop sidebar only; the attribute is readable while hidden. */
const moreGroup = (page: Page) => page.getByTestId("admin-nav-more");
/**
 * The dashboard card whose <h2> reads `heading`, scoped to the page's <main> so
 * neither nav can match. `.last()` picks the innermost white container around
 * that heading — the card itself rather than the grid cell wrapping it. A second
 * card with the same <h2> would not be picked silently: every test also asserts
 * the heading by role + exact name, which is a strict-mode violation on two.
 */
const card = (page: Page, heading: string) =>
  page.locator("main div.bg-surface").filter({ has: page.getByRole("heading", { name: heading, exact: true }) }).last();
/** The pills of the open admin nav, or anywhere on the page.
 *  MEH-2359: the pending-businesses count sits on «בתי עסק» only. */
// he.json admin.common.items_pending_label is an ICU plural (one / two / other).
const pendingLabel = (count: number) =>
  count === 1 ? "פריט אחד לאישור" : count === 2 ? "שני פריטים לאישור" : `${count} פריטים לאישור`;
const pill = (scope: Page | Locator, count: number) => scope.locator(`[aria-label="${pendingLabel(count)}"]:visible`);
/** A visible link of the open admin nav (never the home's queue rows) by its accessible-name prefix — the pill text is part of the name. */
const navLink = (nav: Locator, label: string) =>
  nav.getByRole("link", { name: new RegExp(`^${label}`) }).locator("visible=true");

// ── MT:ANALYTICS:19-22 → MEH-2359 — /admin «מה מחכה לטיפול» ───────────────

test.describe("/admin — «מה מחכה לטיפול»", () => {
  test("control: every read the home makes is stubbed", async ({ page }) => {
    const stub = await stubAdmin(page);
    await openDashboard(page);
    expect(stub.unstubbed, "an /api/* read reached the 404 catch-all — a stub is missing").toEqual([]);
    // MEH-2399 (admin/dashboard-data.js): the layout and the home share ONE /admin/dashboard fetch.
    expect(stub.dashboardCalls(), "the layout and the page share one /admin/dashboard read").toBe(1);
  });

  // MEH-2359, 30/12/2026: one card says how many decisions wait and which is first; «להתחיל» opens them all.
  test("the card counts what waits and «להתחיל» opens it, and no stat cards / charts / health panel", async ({ page }) => {
    await stubAdmin(page, { approvals: [NEW_BUSINESS, NAME_CHANGE] });
    await openDashboard(page);
    const panel = pendingPanel(page);
    await expect(panel.getByRole("heading", { name: "שני דברים מחכים לך" })).toBeVisible();
    await expect(panel).toContainText("הכי דחוף: בית עסק חדש, עסק ממתין");
    await expect(page.getByRole("link", { name: /^סטטיסטיקה ואנליטיקס/ })).toHaveAttribute("href", /\/admin\/analytics$/);
    // The 12g furniture — pinned ABSENT, by the selectors 12g pinned it present with.
    await expect(page.locator("main span.text-3xl"), "no stat cards").toHaveCount(0);
    await expect(page.locator("main svg polyline"), "no line chart").toHaveCount(0);
    for (const heading of ["לוח מחוונים", "בתי עסק חדשים — 6 חודשים אחרונים", "משתמשים פעילים — 30 ימים אחרונים", "ערים מובילות", "בריאות שרת — שעה אחרונה", "פעילות אחרונה"]) {
      await expect(page.getByRole("heading", { name: heading }), `"${heading}" left the home`).toHaveCount(0);
    }
    await panel.getByRole("link", { name: "להתחיל" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "עסק ממתין" })).toBeVisible();
  });

  // A row exists only for a kind that waits; WhatsApp failures are counted by the dashboard.
  test("one row for each kind that waits, and the row starts with that kind", async ({ page }) => {
    await stubAdmin(page, { approvals: [NEW_BUSINESS, NAME_CHANGE], dashboard: dashboard({ stats: { undelivered_whatsapp_7d: 5 } }) });
    await openDashboard(page);
    const rows = queuesPanel(page).getByRole("link");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(1)).toContainText("בקשות שינוי שם");
    await expect(rows.nth(1).locator("span.bg-warning-200")).toHaveText("1");
    await expect(rows.nth(2)).toHaveAttribute("href", /\/admin\/whatsapp-failures$/);
    await expect(rows.nth(2).locator("span.bg-warning-200")).toHaveText("5");
    await rows.nth(1).click();
    await expect(page.getByRole("heading", { level: 1, name: "חוות האגס" })).toBeVisible();
  });

  test("with nothing waiting one line says so and nothing is yellow", async ({ page }) => {
    await stubAdmin(page, { approvals: [], dashboard: dashboard({ stats: { pending_producers: 0, open_reports: 0 }, pending_producers: [] }) });
    await openDashboard(page);
    await expect(pendingPanel(page).getByText("אין מה לאשר")).toBeVisible();
    await expect(queuesPanel(page)).toHaveCount(0);
    await expect(page.locator(".bg-warning-200"), "no yellow count on the page or in either nav").toHaveCount(0);
  });
});

// ── MEH-2359 — /admin/approvals, one item at a time ────────────────────────

test.describe("/admin/approvals", () => {
  test("a decision is sent when its «ביטול» is gone, and the next item is on screen at once", async ({ page }) => {
    const writes: Rec[] = [];
    const approvals = [NEW_BUSINESS, NAME_CHANGE];
    await stubAdmin(page, { approvals });
    await page.route(/\/api\/admin\/producers\/[^/]+\/approve/, (r) => { rec(r, writes); approvals.shift(); return json(r, {}); });
    await page.goto("/he/admin/approvals");
    await expect(page.getByRole("heading", { level: 1, name: "עסק ממתין" })).toBeVisible({ timeout: 15_000 });
    // A press in the first moment of an item is ignored, so it is pressed until it counts.
    await expect(async () => {
      await page.getByTestId("approval-approve").click();
      await expect(page.getByRole("heading", { level: 1, name: "חוות האגס" })).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByTestId("approvals-left")).toHaveText("נשאר אחד");
    expect(writes, "nothing is sent while \"ביטול\" is on screen").toEqual([]);
    await expect.poll(() => writes.length, { timeout: 15_000 }).toBe(1);
  });

  test("the keyboard: 1 approves, Ctrl+Z takes it back and nothing is sent", async ({ page }) => {
    const writes: Rec[] = [];
    await stubAdmin(page, { approvals: [NEW_BUSINESS, NAME_CHANGE] });
    await page.route(/\/api\/admin\/producers\/[^/]+\/approve/, (r) => { rec(r, writes); return json(r, {}); });
    await page.goto("/he/admin/approvals");
    const first = page.getByRole("heading", { level: 1, name: "עסק ממתין" });
    await expect(first).toBeFocused({ timeout: 15_000 });
    // A press in the first moment of an item is ignored, so it is pressed until it counts.
    const second = page.getByRole("heading", { level: 1, name: "חוות האגס" });
    await expect(async () => {
      await page.keyboard.press("Digit1");
      await expect(second).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await page.keyboard.press("Control+KeyZ");
    await expect(first).toBeVisible();
    expect(writes).toEqual([]);
  });
});

// ── MT:ANALYTICS:25, :26 — /admin/settings vacation mode ───────────────────

async function openSettings(page: Page): Promise<void> {
  await page.goto("/he/admin/settings");
  await expect(page.getByRole("heading", { name: /^מצב חופשה/ }), "control: the settings page never rendered").toBeVisible({ timeout: 15_000 });
}
/** The vacation block — the page carries two other switches (holiday window, Friday mode) above it.
 *  Same shape and same reasoning as `card()`: <main>-scoped, innermost white container around the heading. */
const vacationBlock = (page: Page) =>
  page.locator("main div.bg-surface").filter({ has: page.getByRole("heading", { name: /^מצב חופשה/ }) }).last();
const vacationSwitch = (page: Page) => vacationBlock(page).getByRole("switch");
const vacationSave = (page: Page) => page.getByRole("button", { name: "שמרי מצב חופשה" });
const returnDate = (page: Page) => page.getByLabel("אני בחופשה עד");

test.describe("/admin/settings — vacation mode", () => {
  test("control: every read the settings page makes is stubbed", async ({ page }) => {
    const stub = await stubAdmin(page);
    await openSettings(page);
    await expect(vacationSwitch(page)).toHaveAttribute("aria-checked", "false");
    expect(stub.unstubbed, "an /api/* read reached the 404 catch-all — a stub is missing").toEqual([]);
  });

  // MT:ANALYTICS:25 — on + date + save → toast; reload persists; off → toast; reload → date gone.
  test("toggle on + date + save posts {active,return_date} and persists; toggle off posts active:false and clears the date", async ({ page }) => {
    const writes: Rec[] = [];
    await stubAdmin(page, { writes });
    await openSettings(page);
    await expect(vacationSave(page), "nothing dirty yet").toBeDisabled();
    await vacationSwitch(page).click();
    await expect(vacationSwitch(page)).toHaveAttribute("aria-checked", "true");
    await pickDate(page, returnDate(page), "2026-10-01");
    await expect(vacationSave(page)).toBeEnabled();
    await vacationSave(page).click();
    await expect(page.getByText(`מצב חופשה הופעל עד ${formatDate("2026-10-01", "he", "dayMonth")}`)).toBeVisible();
    expect(writes).toEqual([{ method: "POST", url: "/admin/settings/vacation", body: { active: true, return_date: "2026-10-01" } }]);
    // MEH-3153: open*() is itself a full document load (page.goto), so it is
    // the reload. A page.reload() right before it raced two navigations: on
    // WebKit the reloaded page's in-flight /auth/me was aborted by the goto,
    // AdminShell saw no user and pushed /login over the goto.
    await openSettings(page);
    await expect(vacationSwitch(page), "the reload reads the persisted state back").toHaveAttribute("aria-checked", "true");
    await expectDate(returnDate(page), "2026-10-01");
    await vacationSwitch(page).click();
    await expect(returnDate(page), "the date field hides with the toggle off").toHaveCount(0);
    await vacationSave(page).click();
    await expect(page.getByText("מצב חופשה בוטל")).toBeVisible();
    expect(writes[1]).toEqual({ method: "POST", url: "/admin/settings/vacation", body: { active: false, return_date: null } });
    // MEH-3153: open*() is itself a full document load (page.goto), so it is
    // the reload. A page.reload() right before it raced two navigations: on
    // WebKit the reloaded page's in-flight /auth/me was aborted by the goto,
    // AdminShell saw no user and pushed /login over the goto.
    await openSettings(page);
    await expect(vacationSwitch(page)).toHaveAttribute("aria-checked", "false");
    await expect(returnDate(page)).toHaveCount(0);
  });

  // MT:ANALYTICS:26 — on with no date → save disabled + the red inline warning.
  test("toggle on without a date keeps save disabled and shows the red warning", async ({ page }) => {
    const writes: Rec[] = [];
    await stubAdmin(page, { writes });
    await openSettings(page);
    await vacationSwitch(page).click();
    await expectDate(returnDate(page), "");
    await expect(vacationSave(page)).toBeDisabled();
    const warn = page.getByText("חובה לציין תאריך חזרה כשמצב חופשה מופעל");
    await expect(warn).toBeVisible();
    await expect(warn).toHaveClass(/text-error/);
    await pickDate(page, returnDate(page), "2026-10-01");
    await expect(warn).toHaveCount(0);
    await expect(vacationSave(page)).toBeEnabled();
    expect(writes, "nothing was sent while the form was invalid").toEqual([]);
  });
});

// ── MT:ANALYTICS:28, :29 — the AI risk badge on the queue ──────────────────

test.describe("/admin/producers — the risk badge", () => {
  const RISK_ROWS = [
    row({ id: 1, name: "עסק ללא ציון", risk_score: null, risk_reasoning: null }),
    row({ id: 2, name: "עסק ירוק", risk_score: 20, risk_reasoning: "פרופיל מלא, טלפון ישראלי, קטגוריה רגילה." }),
    row({ id: 3, name: "עסק צהוב", risk_score: 50, risk_reasoning: "תיאור קצר מאוד ואין תמונות." }),
    row({ id: 4, name: "עסק אדום", risk_score: 90, risk_reasoning: "שם גנרי, טלפון זר, קטגוריה רגישה." }),
  ];
  const badge = (page: Page, name: string) => page.getByRole("row", { name: new RegExp(name) }).locator("span[title]").filter({ hasText: /סיכון/ });

  // MT:ANALYTICS:28 — colour-coded by score: green ≤30 / yellow 31-70 / red >70 / no badge for null.
  // (The "fresh signup + ~10 s" half is the Anthropic call — backend.) The risk column is md:table-cell,
  // so text and classes are asserted rather than visibility.
  test("null → no badge; 20 → green; 50 → yellow; 90 → red, each with its score", async ({ page }) => {
    await stubAdmin(page, { rows: RISK_ROWS });
    await page.goto("/he/admin/producers");
    await expect(page.getByRole("row", { name: /עסק אדום/ })).toBeVisible({ timeout: 15_000 });
    await expect(badge(page, "עסק ללא ציון")).toHaveCount(0);
    await expect(badge(page, "עסק ירוק")).toHaveText("סיכון נמוך (20)");
    await expect(badge(page, "עסק ירוק")).toHaveClass(/bg-primary\/20/);
    await expect(badge(page, "עסק צהוב")).toHaveText("סיכון בינוני (50)");
    await expect(badge(page, "עסק צהוב")).toHaveClass(/bg-warning-100/);
    await expect(badge(page, "עסק אדום")).toHaveText("סיכון גבוה (90)");
    await expect(badge(page, "עסק אדום")).toHaveClass(/bg-danger-100/);
  });

  // MT:ANALYTICS:29 — the tooltip carries the full Hebrew reasoning, (an unscored business has no badge).
  test("the badge's tooltip is the reasoning text", async ({ page }) => {
    await stubAdmin(page, { rows: RISK_ROWS });
    await page.goto("/he/admin/producers");
    await expect(page.getByRole("row", { name: /עסק אדום/ })).toBeVisible({ timeout: 15_000 });
    await expect(badge(page, "עסק אדום")).toHaveAttribute("title", "שם גנרי, טלפון זר, קטגוריה רגישה.");
    await expect(badge(page, "עסק ירוק")).toHaveAttribute("title", "פרופיל מלא, טלפון ישראלי, קטגוריה רגילה.");
  });
});

// ── MT:ANALYTICS:44-47 → MEH-2359 — the sidebar pill + the queue filter ────

test.describe("admin nav — the pending-businesses pill, the queue filter, «עוד»", () => {
  // MT:ANALYTICS:44/45 — the yellow pill carries pending_producers, on «בתי עסק». The home has
  // no pill: its card counts every kind, and two different numbers would sit side by side.
  test("«בתי עסק» carries a yellow pill with the pending-businesses count, «מה מחכה לטיפול» none", async ({ page }) => {
    await stubAdmin(page, { dashboard: dashboard({ stats: { pending_producers: 3, pending_moderation_count: 9 } }) });
    await openDashboard(page);
    const nav = await openAdminNav(page);
    const pills = pill(nav, 3);
    await expect(pills).toHaveCount(1);
    await expect(pills).toHaveText("3");
    await expect(pills).toHaveClass(/bg-warning-200/);
    await expect(pills).toHaveAttribute("title", "3 פריטים ממתינים לאישור");
    await expect(pills.locator("xpath=ancestor::a[1]")).toHaveAttribute("href", /\/admin\/producers$/);
    await expect(pill(page, 9), "the old moderation aggregate is not a pill anywhere").toHaveCount(0);
  });

  // MT:ANALYTICS:46 — the pill survives a route change; the layout re-reads on every pathname.
  test("moving to /admin/producers keeps the pill — the layout re-reads the count on the new pathname", async ({ page }) => {
    // open_reports 0: the fixture's one open report would be a third «1» pill, on «דיווחים».
    const stub = await stubAdmin(page, { dashboard: dashboard({ stats: { open_reports: 0 } }) });
    await openDashboard(page);
    const before = stub.dashboardCalls();
    const producersLink = navLink(await openAdminNav(page), "בתי עסק");
    await expect(producersLink, "the nav link to the queue is visible").toBeVisible();
    await producersLink.click();
    await expect(page).toHaveURL(/\/admin\/producers$/);
    await expect(page.getByRole("heading", { name: /בתי עסק/ }).first()).toBeVisible();
    await expect(pill(await openAdminNav(page), 1)).toHaveCount(1);
    // MEH-3090: polled, not read once. The provider keeps the old `data`
    // while it re-reads (admin/dashboard-data.js), so every assertion above is
    // already true BEFORE the new request is sent — the read fires from an
    // effect after the new page commits, and a one-shot read here could beat
    // it (CI run 44378115964). The poll still fails if the re-read never comes.
    await expect
      .poll(() => stub.dashboardCalls(), { message: "one more /admin/dashboard read for the new pathname" })
      .toBeGreaterThan(before);
  });

  // MT:ANALYTICS:47 — once the count reaches 0 the pill is gone on the next load.
  test("when the count is 0 the next load renders no pill", async ({ page }) => {
    const stub = await stubAdmin(page, { dashboard: dashboard({ stats: { open_reports: 0 } }) });
    await openDashboard(page);
    await expect(pill(await openAdminNav(page), 1)).toHaveCount(1);
    stub.setDashboard(dashboard({ stats: { pending_producers: 0, open_reports: 0 }, pending_producers: [] }));
    // MEH-3153: openDashboard() is itself a full document load (page.goto), so it is
    // the reload. A page.reload() right before it raced two navigations: on
    // WebKit the reloaded page's in-flight /auth/me was aborted by the goto,
    // and the layout pushed /login over it (MEH-3172).
    await openDashboard(page);
    await expect(navLink(await openAdminNav(page), "מה מחכה לטיפול"), "the nav is rendered").toBeVisible();
    await expect(page.locator('[aria-label$="לאישור"]')).toHaveCount(0);
  });

  // MT:MEH-2359:3 — a queue is listed only while its count is > 0; «דיווחים» stays at 0.
  test("the queues section lists «דיווחים» at 0 and every other queue only while it has items", async ({ page }) => {
    await stubAdmin(page, { dashboard: dashboard({ stats: { open_reports: 0, pending_kashrut_requests: 0, recipes_awaiting_review: 4 } }) });
    await openDashboard(page);
    const nav = await openAdminNav(page);
    await expect(navLink(nav, "דיווחים")).toBeVisible();
    await expect(navLink(nav, "מתכונים")).toBeVisible();
    await expect(pill(nav, 4).locator("xpath=ancestor::a[1]")).toHaveAttribute("href", /\/admin\/recipes$/);
    for (const label of ["פניות", "תעודות", "בקשות קטגוריה", "בקשות שינוי שם", "הודעות שלא נמסרו", "חוויות"]) {
      await expect(navLink(nav, label), `"${label}" is hidden at 0`).toHaveCount(0);
    }
  });

  // MT:MEH-2359:6 — the endpoint dies: «!» on both approvals entries and every queue listed, none hidden.
  test("when /admin/dashboard fails the approvals entries show «!» and every queue is listed without a count", async ({ page }) => {
    await stubAdmin(page, { dashboardStatus: 500 });
    await page.goto("/he/admin");
    const nav = await openAdminNav(page);
    const unknown = nav.locator('[aria-label="לא הצלחנו לטעון את המידע."]:visible');
    await expect(unknown).toHaveCount(2);
    await expect(unknown.first()).toHaveText("!");
    for (const label of ["דיווחים", "פניות", "תעודות", "בקשות קטגוריה", "בקשות שינוי שם", "הודעות שלא נמסרו", "חוויות", "מתכונים"]) {
      await expect(navLink(nav, label), `"${label}" stays listed`).toBeVisible();
    }
    await expect(page.locator('[aria-label$="לאישור"]'), "no numeric pill while the count is unknown").toHaveCount(0);
  });

  // MT:MEH-2359:4 — «עוד» is collapsed on the home and opens itself on a deep link into one of its pages.
  test("«עוד» is closed on /admin and open on /admin/settings, where the active item lives", async ({ page }) => {
    await stubAdmin(page);
    await openDashboard(page);
    await expect(moreGroup(page)).not.toHaveAttribute("open", /.*/);
    await openSettings(page);
    await expect(moreGroup(page)).toHaveAttribute("open", /.*/);
    // A plain locator, not getByRole: on the phone the sidebar is display:none and role queries skip hidden nodes.
    await expect(moreGroup(page).locator("a", { hasText: "הגדרות" })).toHaveAttribute("aria-current", "page");
  });
});
