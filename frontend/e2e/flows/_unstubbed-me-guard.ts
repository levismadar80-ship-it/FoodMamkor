/**
 * Module:   _unstubbed-me-guard
 * Purpose:  Make a fake-token spec FAIL, with the exact URL, when the page calls
 *           `/api/producers/me` or `/api/producers/me/**` and no `page.route` of
 *           the spec answered it — instead of the call reaching the real backend,
 *           drawing a 401, failing the refresh and ending the session in silence.
 * Touches:  page.route() on the Playwright `page` fixture — no DOM, no app code.
 * Does NOT: touch a request that carries a REAL token (a JWT: storageState, the
 *           API login in flows/40, global-setup) — those calls are legitimate and
 *           pass through untouched. Does not touch any other /api path.
 * Related:  flows/_cloudinary-stub.ts (the shared `test` fixture that installs
 *           this, so every flows/** spec gets it by its existing import) ·
 *           frontend/lib/api.js:75-79 (the Bearer header this reads) ·
 *           flows/manual/dashboard-manage-events.spec.ts:91-104 (the two
 *           incidents this exists for, 08/11 and 11/11).
 * History:  MEH-2957 (creation); MEH-4259 follow-up (also answers the
 *           dashboard's email-status hint for a fake token, see below).
 *
 * ── WHY THE ORDER WORKS ─────────────────────────────────────────────────────
 * Playwright runs route handlers in REVERSE registration order: the last one
 * registered that matches is tried first, and it reaches an earlier one only by
 * calling `route.fallback()`. This guard is registered by the fixture BEFORE the
 * spec body runs, so every `page.route` the spec writes wins over it. The guard
 * therefore only ever sees a request that no spec handler claimed. Verified by a
 * run, not assumed (PR body, MEH-2957): a spec that stubs the path stays green,
 * and the same spec with the stub removed goes red with this message.
 *
 * ── WHY THE GATE IS THE TOKEN, NOT storageState ─────────────────────────────
 * The failure has one cause: a token the backend cannot accept. The specs that
 * fake a session put a non-JWT string in localStorage (`"e2e-token"` in 24
 * specs); every real login — storageState, or the API login `flows/40` does
 * without storageState — carries a three-segment JWT. Gating on the token reads
 * the one thing that decides whether the backend will answer 401, so a spec that
 * logs in for real is never touched, however it logged in.
 *
 * ── WHY IT FULFILS 599 AND THROWS ───────────────────────────────────────────
 * The request is answered (never left hanging) with a status nothing in the app
 * maps to "session expired", so api.js does not log the user out and turn the
 * page into /login. The handler then throws: Playwright reports an exception in
 * a route handler as the failure of the running test and ends it at once —
 * measured, the test ended ~140 ms in, its pending locator logging "Test ended"
 * — so the report's FIRST error is this message, not a locator timeout.
 */
import type { Page, Route } from "@playwright/test";

const ME_PATH = /\/api\/producers\/me(\/|$)/;
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const UNSTUBBED_STATUS = 599;

/** True when the Authorization header carries a Bearer token that is not a JWT. */
function isFakeBearer(authorization: string | undefined): boolean {
  const m = /^Bearer\s+(.+)$/.exec(authorization || "");
  return !!m && !JWT.test(m[1].trim());
}

function unstubbedMessage(method: string, url: string, specFile: string): string {
  const { pathname, search } = new URL(url);
  return (
    `Unstubbed call from a fake-token spec: ${method} ${pathname}${search}\n` +
    `  spec: ${specFile}\n` +
    `  הוסיפו page.route לנתיב הזה.\n` +
    `  Unstubbed, the real backend answers the fake token with 401, the refresh ` +
    `fails and api.js ends the session, so the test would fail later on an ` +
    `unrelated locator (MEH-2957).`
  );
}

/** Installs the guard on `page`. Register it before any spec route. */
export async function guardUnstubbedMe(page: Page, specFile: string): Promise<void> {
  await page.route(
    (url) => ME_PATH.test(url.pathname),
    async (route: Route) => {
      const req = route.request();
      if (!isFakeBearer(req.headers()["authorization"])) {
        await route.fallback();
        return;
      }
      const msg = unstubbedMessage(req.method(), req.url(), specFile);
      await route.fulfill({
        status: UNSTUBBED_STATUS,
        contentType: "application/json",
        body: JSON.stringify({ detail: msg }),
      });
      throw new Error(msg);
    },
  );
}

const EMAIL_STATUS_PATH = /\/api\/users\/me\/email-status$/;

/**
 * The dashboard reads `/users/me/email-status` for a hint banner
 * (EmailBouncedBanner, MEH-4259) that no flows spec asserts on. Unstubbed, a
 * fake token draws a 401 there and the session ends (the MEH-2957 class): on
 * 09/12 it failed spec 34 and admin-producers-decisions on the train PR #6205.
 * This answers it «nothing bounced» for a fake token only; a real JWT passes
 * through, and a spec's own page.route still wins (registered later).
 */
export async function stubEmailStatusForFakeToken(page: Page): Promise<void> {
  await page.route(
    (url) => EMAIL_STATUS_PATH.test(url.pathname),
    async (route: Route) => {
      if (!isFakeBearer(route.request().headers()["authorization"])) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ undeliverable: false, can_change: true, email: "seller@example.com" }),
      });
    },
  );
}

const HOLIDAY_HOURS_PATH = /\/api\/producers\/me\/holiday-hours$/;

/**
 * The dashboard home reads `GET /producers/me/holiday-hours` for the
 * pre-holiday row (HolidayHoursRow, MEH-4568) that no flows spec asserts on.
 * Unstubbed, the guard above fails every fake-token dashboard spec on it
 * (dashboard-availability on PR #6342). This answers «nothing to ask» (null,
 * so no row renders) for a fake token's GET only; a real JWT passes through,
 * and a spec's own page.route still wins (registered later).
 */
export async function stubHolidayHoursForFakeToken(page: Page): Promise<void> {
  await page.route(
    (url) => HOLIDAY_HOURS_PATH.test(url.pathname),
    async (route: Route) => {
      const req = route.request();
      if (req.method() !== "GET" || !isFakeBearer(req.headers()["authorization"])) {
        await route.fallback();
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: "null" });
    },
  );
}

const CATALOG_CONNECTIONS_PATH = /\/api\/producers\/me\/catalog-connections$/;

/**
 * The products card on the dashboard edit page reads
 * `GET /producers/me/catalog-connections` for the «ייבוא מגיליון» block
 * (CatalogSync, MEH-4425), which no flows spec except its own asserts on.
 * Unstubbed, the guard above fails every fake-token spec that opens the edit
 * page (dashboard-delivery on PR #6564). This answers «no list connected»
 * (an empty array) for a fake token's GET only; a real JWT passes through, and
 * a spec's own page.route still wins (registered later).
 */
export async function stubCatalogConnectionsForFakeToken(page: Page): Promise<void> {
  await page.route(
    (url) => CATALOG_CONNECTIONS_PATH.test(url.pathname),
    async (route: Route) => {
      const req = route.request();
      if (req.method() !== "GET" || !isFakeBearer(req.headers()["authorization"])) {
        await route.fallback();
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: "[]" });
    },
  );
}
