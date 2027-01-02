/**
 * Spec:     96-every-page-press-twice (MEH-4467)
 * Purpose:  No button on any page sends the same write twice when it is
 *           pressed twice while the first request is still out. Every page of
 *           ../axe-routes.ts, as a guest and signed in per role.
 * Found:    24/12/2026, the admin settings' «בדוק WhatsApp» and «בדוק
 *           Cloudinary»: a message and a call, each sent twice.
 *           And (25/12) what each press opened, a window, a menu or a closed
 *           row, is measured with 200% text, on a phone (375) and a computer (1280): `94-every-page-big-text` reads a
 *           page only as it opens. And (31/12) at the normal size: nothing of
 *           the page lies over a menu, no short label breaks in two.
 * Does NOT: see a switch whose two presses send two different writes, a form
 *           that refused the values it was given, a write that leaves late (a
 *           debounce, a delete with «ביטול»), or a button more than two
 *           presses deep (`_press-twice.ts` «Blind to»). The send forms a
 *           visitor meets first (order, contact, event sign-up, newsletter, the
 *           owner's break) are tapped with a real finger in
 *           69-send-once-and-offline.
 * Runs:     in CI nightly, a seventh of the pages a night; the self-tests in
 *           every E2E run.
 * Writes:   none reach the backend but the session's own refresh; each is held
 *           in the browser.
 * Control:  the self-tests: a button with no lock is found, a locked one is not;
 *           the contact form's page must have sent something; and a page that
 *           turned into the sign-in page fails.
 */
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Page } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";
import { pagesOf } from "../axe-routes";
import { GUEST_PAGES, NOT_TONIGHT, SIGNED_IN_ROLES, keepRefreshedSession, notProvisioned, pageTurns, resolvePath, sessionOf } from "./_every-page";
import { pressEveryButtonTwice, type PressReport } from "./_press-twice";
import { stableCatalog } from "./_stable-catalog";

const PHONE = { width: 375, height: 812 };
const COMPUTER = { width: 1280, height: 800 };
const isPhone = (project: string) => project === "mobile";
// A window has other rules on a computer (`md:`), so the pages are walked at both widths.
test.use({ viewport: async ({}, use, info) => use(isPhone(info.project.name) ? PHONE : COMPUTER) });
test.use({ loadGuard: "off" }); // a held write and a page left mid-request log errors by design
test.describe.configure({ timeout: 400_000 });

test.beforeEach(({}, info) => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
  test.skip(!["mobile", "desktop"].includes(info.project.name), "one phone and one computer width");
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name and the title: the self-tests are drawn for a phone
  test.skip(!isPhone(info.project.name) && info.title.startsWith("self-test"), "the self-tests run once, on the phone");
});

/** What was pressed and what left, kept with the test: a page that sent nothing is seen, not assumed. */
async function note(report: PressReport): Promise<void> {
  test.info().annotations.push({ type: "pressed", description: `${report.pressed.length} buttons, ${report.missed.length} not found again, sent: ${report.writes.join(" · ") || "nothing"}; windows: ${report.windows.join(", ") || "none"}; measured ${report.measured} times, does not fit: ${report.unfit.length}` });
  await test.info().attach("pressed", { body: [...report.pressed, "", "not found again:", ...report.missed, "", "does not fit at 200%:", ...report.unfit, "", "covered or broken labels:", ...report.faults].join("\n"), contentType: "text/plain" });
}

/** Where the parts every page shares (the footer, the owner's assistant) are pressed. */
const CHROME_PAGES = new Set(["/", "/producer/dashboard"]);

/** Pages that show no button of their own (billing is closed to the test business). Any other page with none pressed did not open as it should. */
const NO_BUTTONS = new Set([
  "/categories", "/about/process", "/about/badges", "/about/why-local",
  "/about/for-businesses/guides", "/accessibility", "/terms", "/account-deleted",
  "/business-gone", "/join/for/[type]", "/stories/[slug]", "/producer/dashboard/billing",
  "/help/cancel", "/terms/business",
  // Tables to read; «עוד» shows under a page's worth of rows only.
  "/admin/audit-log", "/admin/whatsapp-failures",
  // Opened from a link in a message: without a real one they only say it is not valid, so their button is NOT checked here.
  "/reset-password", "/verify-email", "/claim", "/owner-invite",
  "/staff-invite", "/delivery-waitlist/host-confirm", "/delivery-waitlist/unsubscribe", "/freshness/confirm",
  "/holiday-hours/confirm", "/newsletter/confirm", "/newsletter/unsubscribe", "/oauth/authorize",
  "/order-destinations/verify", "/order/handover", "/unsubscribe/cart-reminders", "/unsubscribe/order-copies",
  "/unsubscribe/owner", "/unsubscribe/weekly",
  "/dev/viewport", "/producer/dashboard/rescue/counter-card",
]);

const BREAD = "לחם מחמצת";
// Words a page's buttons must hold; a page with no row asks for nothing more than NO_BUTTONS does.
const DAY_SHEET = "/producer/dashboard/orders/day";
const GOOGLE_PROFILE = "/producer/dashboard/google-profile";
const VIDEO_QUEUE = "/admin/videos";
const MUST_PRESS: Record<string, string> = { "/cart": BREAD, [DAY_SHEET]: "order-day-print", [GOOGLE_PROFILE]: "google-profile-pick", [VIDEO_QUEUE]: "video-approve" };

/**
 * /cart and /favorites are empty for the test visitor, and then show links
 * only: nothing was pressed there until 29/12/2026. So the page is answered
 * with a real business of the site, saved, and with a menu for it in the cart
 * (staging has no business of its own that takes orders). All of it stays in
 * this browser. Returns the reads to answer with.
 * The day sheet has buttons only while the demo business has something to hand
 * over, which changes from night to night (30/12/2026: nothing was pressed), so
 * it is answered with rescue bags on two days.
 * The Google profile page asks Google itself: Google refuses staging's calls
 * (400), and each press was a 503 in Sentry (31/12/2026). So it is answered
 * with a tool that works and one profile found.
 * No new video waits for approval since 30/12/2026, so the queue on staging is
 * empty once its last one is answered (2/1/2027: nothing was pressed): it is
 * answered with one waiting video.
 */
async function fillPage(page: Page, route: string): Promise<Record<string, string>> {
  if (route === DAY_SHEET) {
    const day = (ahead: number) => {
      const at = (hours: number) => new Date(Date.now() + ahead * 86_400_000 + hours * 3_600_000).toISOString();
      return { day: at(0).slice(0, 10), lines: [], bags: [{ id: `a1b2c3d4-0000-4000-8000-0000000000c${ahead}`, item_name: BREAD, qty_total: 5, reserved: 2, pickup_start: at(0), pickup_end: at(2) }] };
    };
    return { "/api/producers/me/orders/prep": JSON.stringify({ days: [day(2), day(3)] }) };
  }
  if (route === GOOGLE_PROFILE) {
    return {
      "/api/producers/me/google-profile": JSON.stringify({ available: true, google_place_id: null }),
      "/api/producers/me/google-profile/candidates": JSON.stringify({ candidates: [{ place_id: "ChIJ-press-twice", display_name: BREAD, formatted_address: "הרצל 1, חיפה" }] }),
    };
  }
  if (route === VIDEO_QUEUE) {
    const pending = { provider: "instagram", id: "press-twice", url: "https://www.instagram.com/reel/press-twice/", plays_in_page: false };
    return { "/api/admin/videos/pending": JSON.stringify([{ producer_id: "a1b2c3d4-0000-4000-8000-0000000000d1", producer_name: BREAD, pending, pending_at: new Date().toISOString(), live: null }]) };
  }
  if (route !== "/cart" && route !== "/favorites") return {};
  const rows = stableCatalog((await (await page.request.get("/api/producers?limit=20")).json()) as Array<{ id: string }>).slice(0, 2);
  expect(rows, "two businesses to fill the page with").toHaveLength(2);
  const now = Date.now();
  if (route === "/favorites") {
    return { "/api/users/me/favorites": JSON.stringify(rows.map((producer) => ({ producer_id: producer.id, producer, created_at: new Date(now).toISOString() }))) };
  }
  const { id } = rows[0];
  const bread = "a1b2c3d4-0000-4000-8000-0000000000b1";
  await page.addInitScript(([key, cart]) => localStorage.setItem(key, cart), [`meh_cart_${id}`, JSON.stringify({ picks: { [bread]: 1 }, at: now })]);
  const at = (hours: number) => new Date(now + hours * 3_600_000).toISOString();
  return {
    [`/api/producers/${id}/order-menu`]: JSON.stringify({
      producer_id: id, business_id_number: "", cancel_cutoff_hours: 24, lead_time_hours: 0, min_order_agorot: null, stock: [],
      slots: [{ start: at(48), end: at(50), fulfilment: "pickup", alcohol_ok: true, location_id: null, zone_name: null }],
      products: [{ id: bread, name: BREAD, image_url: null, price_min_agorot: 3200, price_max_agorot: 3200, price_unit: "unit", price_is_estimate: false, in_stock: true, contains_alcohol: false, variants: [], option_groups: [] }],
    }),
  };
}

// All pages take about 25 minutes of one worker, so on a PR only the self-tests run.
// The computer walks other pages than the phone on the same night.
const pageTurn = pageTurns(() => (isPhone(test.info().project.name) ? 0 : 3));

const ORIGIN = "https://press.test"; // https: a page gets crypto.randomUUID there only
const sends = (body: string) => `fetch('/api/contact',{method:'POST',body:'${body}'})`;
const SEND = sends("hi");
const HI = ["POST /api/contact hi"];
const BYE = ["POST /api/contact bye"];
for (const { what, label, onclick, writes, doubled } of [
  { what: "a button with no lock is found", label: "send", onclick: SEND, writes: HI, doubled: ["\"||send\" sent 2×: POST /api/contact hi"] },
  { what: "both buttons of a dialog a button opens are pressed, also after the first one sent", label: "open", onclick: "document.querySelector('dialog').showModal()", writes: [...HI, ...BYE], doubled: ["\"||send\" sent 2×: POST /api/contact hi", "\"||remove\" sent 2×: POST /api/contact bye"] },
  { what: "an id made per press does not hide the second one", label: "send", onclick: SEND.replace("'hi'", "'hi '+crypto.randomUUID()"), writes: ["POST /api/contact hi #"], doubled: ["\"||send\" sent 2×: POST /api/contact hi #"] },
  { what: "a button that locks itself passes", label: "send", onclick: `this.disabled=true;${SEND}`, writes: HI, doubled: [] },
]) {
  test(`self-test: ${what}`, async ({ page }) => {
    // The search field takes the button away when it is typed into, as a list that matches nothing does.
    await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: `<main><input type="search" oninput="this.nextElementSibling.remove()"><button onclick="${onclick}">${label}</button><dialog><button onclick="${SEND}">send</button><button onclick="${sends("bye")}">remove</button></dialog></main>` }));
    const report = await pressEveryButtonTwice(page, `${ORIGIN}/`);
    expect(report.writes, "control: the press sent a write").toEqual(writes);
    expect(report.doubled).toEqual(doubled);
    expect(report.missed, "every button it saw was pressed").toEqual([]);
  });
}

for (const { what, dialog, unfit } of [
  { what: "a row that cannot wrap in a window is found", dialog: `<div style="display:flex">${["one", "two", "three"].map((w) => `<button style="flex-shrink:0;font-size:1rem;width:10rem">${w}</button>`).join("")}</div>`, unfit: /"\|\|open" opened: button/ },
  { what: "a button below a window that does not scroll is found", dialog: '<div style="position:fixed;inset:0;overflow:hidden"><p style="height:60rem">x</p><button>send</button></div>', unfit: /"\|\|open" opened: button/ },
  { what: "the same button in a window that scrolls is not", dialog: '<div style="position:fixed;inset:0;overflow:auto"><p style="height:60rem">x</p><button>send</button></div>', unfit: /^$/ },
]) {
  test(`self-test: ${what}`, async ({ page }) => {
    await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: `<meta name="viewport" content="width=device-width"><main><button onclick="document.querySelector('dialog').showModal()">open</button><dialog>${dialog}</dialog></main>` }));
    const report = await pressEveryButtonTwice(page, `${ORIGIN}/`);
    expect(report.measured, "control: something was measured").toBeGreaterThan(0);
    expect(report.unfit.join("\n")).toMatch(unfit);
  });
}

test("self-test: a given read is never asked of the server, whatever its query", async ({ page }) => {
  const asked: string[] = [];
  const read = (q: string) => `<button value="/api/${q}?q=1" onclick="fetch(this.value).then((a) => a.text()).then((x) => { this.textContent = x; })">${q}</button>`;
  // A real server: what the check asks for itself (route.fetch) does not pass page.route.
  const server = createServer((req, res) => {
    if (req.url?.startsWith("/api/")) asked.push(req.url);
    res.setHeader("Content-Type", "text/html").end(req.url === "/" ? `<main>${read("given")}${read("other")}</main>` : "server");
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  try {
    const { port } = server.address() as AddressInfo;
    const report = await pressEveryButtonTwice(page, `http://127.0.0.1:${port}/`, { given: { "/api/given": "ours" } });
    expect(report.pressed).toContain("||ours");
    // The press is over before its read arrives: the server hears it a moment later.
    await expect.poll(() => asked, { message: `control: the other read reached the server; not pressed: ${JSON.stringify(report.missed)}` }).toEqual(["/api/other?q=1"]);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

for (const { what, bar, label, faults } of [
  { what: "a bar over a menu and a label in two lines are found", bar: 9, label: "width:5rem", faults: 2 },
  { what: "the same menu above the bar, its label whole, is clean", bar: 0, label: "", faults: 0 },
]) {
  test(`self-test: ${what}`, async ({ page }) => {
    const menu = `<div role="menu" hidden style="position:absolute;top:60px;left:20px;width:240px;height:160px;z-index:1;background:#fff"><button role="menuitem" style="${label}">My account page</button></div>`;
    await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: `<main><button onclick="document.querySelector('[role=menu]').hidden=false">open</button>${menu}<div data-testid="bar" style="position:absolute;top:150px;left:0;width:300px;height:40px;background:#ccc;z-index:${bar}"></div></main>` }));
    expect((await pressEveryButtonTwice(page, `${ORIGIN}/`)).faults).toHaveLength(faults);
  });
}

test("self-test: a page that is still loading is waited for, not passed with nothing pressed", async ({ page }) => {
  const late = `setTimeout(() => { document.querySelector('main').innerHTML = '<button onclick="${SEND.replaceAll("'", "&quot;")}">send</button>'; }, 1500)`;
  await page.route(`${ORIGIN}/`, (r) => r.fulfill({ contentType: "text/html", body: `<main><div aria-busy="true">wait</div></main><script>${late}</script>` }));
  const report = await pressEveryButtonTwice(page, `${ORIGIN}/`);
  expect(report.pressed).toEqual(["||send"]);
});

test("self-test: what a page sends as it closes does not reach the server", async ({ page }) => {
  // A real server: page.route does not see a closing page, which is the fault.
  const got: string[] = [];
  const server = createServer((req, res) => {
    if (req.url !== "/") got.push(`${req.method} ${req.url}`);
    res.setHeader("content-type", "text/html");
    res.end(`<main><button onclick="addEventListener('pagehide', () => fetch('/api/producers/me/video', { method: 'DELETE', keepalive: true }))">delete</button><button onclick="this.remove()">next</button></main>`);
  });
  await new Promise<void>((done) => { server.listen(0, "127.0.0.1", done); });
  const report = await pressEveryButtonTwice(page, `http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
  await page.goto("about:blank");
  server.closeAllConnections();
  server.close();
  expect(report.pressed).toContain("||delete");
  expect(got.filter((r) => !r.startsWith("GET")), "a held delete left with the page").toEqual([]);
});

test.describe("a double press sends once, as a guest", () => {
  for (const entry of GUEST_PAGES) {
    const myTurn = pageTurn();
    const mustSend = entry.route === "/contact" ? "POST /api/contact" : "";

    test(entry.route, entry.details ?? {}, async ({ page }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
      test.skip(!myTurn(), NOT_TONIGHT);
      const report = await pressEveryButtonTwice(page, await resolvePath(page, entry), { chrome: CHROME_PAGES.has(entry.route), given: await fillPage(page, entry.route) });
      await note(report);
      expect(NO_BUTTONS.has(entry.route) || report.pressed.length > 0, "control: something was pressed").toBe(true);
      expect(report.pressed.join("\n"), "control: the page shows what it was given, not its load error").toContain(MUST_PRESS[entry.route] ?? "");
      expect(report.doubled, "a write left twice").toEqual([]);
      expect(report.unfit, "what a press opened fits the screen with 200% text").toEqual([]);
      expect(report.faults, "nothing covers what a press opened, and its labels are whole").toEqual([]);
      expect(report.writes.join(), "control: the page's form was sent").toContain(mustSend);
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`a double press sends once, signed in as ${role}`, () => {
    const missing = notProvisioned(role);
    // eslint-disable-next-line playwright/no-skipped-test -- gated on a fixture file and an env var, which the product cannot move
    test.skip(missing !== null, missing ?? "");
    test.use({ storageState: async ({}, use) => use(missing ? undefined : sessionOf(role)) });
    for (const entry of pagesOf(role)) {
      const myTurn = pageTurn();

      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // eslint-disable-next-line playwright/no-skipped-test -- gated on the CI event and the date, which the product cannot move
        test.skip(!myTurn(), NOT_TONIGHT);
        const report = await pressEveryButtonTwice(page, await resolvePath(page, entry), { chrome: CHROME_PAGES.has(entry.route), given: await fillPage(page, entry.route) });
        await note(report);
        expect(NO_BUTTONS.has(entry.route) || report.pressed.length > 0, "control: something was pressed").toBe(true);
        expect(report.pressed.join("\n"), "control: the page shows what it was given, not its load error").toContain(MUST_PRESS[entry.route] ?? "");
        expect(report.doubled, "a write left twice").toEqual([]);
        expect(report.unfit, "what a press opened fits the screen with 200% text").toEqual([]);
        expect(report.faults, "nothing covers what a press opened, and its labels are whole").toEqual([]);
        await keepRefreshedSession(page, role);
      });
    }
  });
}
