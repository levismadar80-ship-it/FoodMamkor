/**
 * Module:   _unstubbed-me-guard
 * Purpose:  Make a fake-token spec FAIL, with the exact URL, when the page calls
 *           `/api/producers/me` or `/api/producers/me/**` and no `page.route` of
 *           the spec answered it — instead of the call reaching the real backend,
 *           drawing a 401, failing the refresh and ending the session in silence.
 * Touches:  page.route() for /me and context.route() for otherwise unstubbed
 *           fake-token /api calls in the shared fixture; no DOM or app code.
 * Does NOT: touch a request that carries a REAL token (a JWT: storageState, the
 *           API login in flows/40, global-setup) — those calls are legitimate and
 *           pass through untouched. Other paths are only observed for fake
 *           tokens; a refresh is failed explicitly as documented below.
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
import type { BrowserContext, Page, Route } from "@playwright/test";
import { forwardReal } from "./_forward-real";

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


const API_PATH = /\/api\//;
const REFRESH_PATH = /\/api\/auth\/refresh$/;

function rejectedMessage(rejected: string[], specFile: string): string {
  const list = rejected.length ? rejected.map((r) => `    ${r}`).join("\n") : "    (none recorded)";
  return (
    `A fake-token session was about to end: the app called /auth/refresh after ` +
    `the backend rejected the fake token (401). Every 401 so far (a probe that opts out of refresh may be listed too):\n${list}\n` +
    `  spec: ${specFile}\n` +
    `  הוסיפו page.route (או context.route, אם הספק פותח לשונית נוספת) לנתיב הזה.\n` +
    `  The app makes this signed-in call and no stub answers it. Let through, ` +
    `the refresh fails and api.js ends the fake session, so the test would fail ` +
    `later on an unrelated locator, or pass by luck (MEH-4707; spec 30 was ` +
    `patched for this three times: MEH-2168, MEH-2600, MEH-4697).`
  );
}

/**
 * MEH-4707 — the root of the MEH-2957 class, for every path.
 *
 * The guard above knows one path. The session ends the same way on ANY call
 * the backend makes with a token: `get_current_user_optional` (backend
 * app/auth.py) answers a present-but-invalid Bearer with 401 even on routes
 * where login is optional, api.js then calls /auth/refresh, the refresh 401s
 * and `_expireSession()` wipes the token. So each new signed-in read the app
 * adds (favorites, saved ids, product-orders on home…) silently logged the
 * fake user out.
 *
 * What it reads: the refresh, not the 401. A probe that opts out of refresh
 * (`skipAuthRefresh`, lib/use-my-orders-nav-gate.js) gets a 401 that ends
 * nothing, and api.js calls /auth/refresh from one place only, its 401
 * interceptor (lib/api.js). So: every fake-token /api call no stub claimed
 * reaches the backend and its 401s are noted; a fake-token /auth/refresh that
 * no stub claimed is answered 599 (not a verdict, so api.js keeps the token)
 * and the handler throws, naming the paths that drew the 401.
 *
 * Why the context: it also covers a tab a spec opens with `context.newPage()`
 * (spec 30's C2), and every `page.route` wins over it (Playwright: page routes
 * take precedence over context routes), so it only sees what no spec stubbed.
 * Why not «fail every unstubbed fake-token call»: public reads carry the
 * header too and the backend ignores it there.
 */
export async function guardFakeToken401(context: BrowserContext, specFile: string): Promise<void> {
  const rejected: string[] = [];
  await context.route(
    (url) => API_PATH.test(url.pathname),
    async (route: Route) => {
      const req = route.request();
      if (!isFakeBearer(req.headers()["authorization"])) {
        await route.fallback();
        return;
      }
      const { pathname } = new URL(req.url());
      if (REFRESH_PATH.test(pathname)) {
        const msg = rejectedMessage(rejected, specFile);
        await route.fulfill({
          status: UNSTUBBED_STATUS,
          contentType: "application/json",
          body: JSON.stringify({ detail: msg }),
        });
        throw new Error(msg);
      }
      let response;
      try {
        response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      } catch {
        // Backend unreachable or the page went away. Abort, never re-send:
        // a fallback would send a POST a second time.
        await route.abort().catch(() => {});
        return;
      }
      try {
        if (response.status() === 401) rejected.push(`${req.method()} ${pathname}`);
        // Snapshot bytes before fulfill; Playwright may dispose the fetched response in between.
        // If even the snapshot fails, surface the failure: this request must never be resent.
        await forwardReal(route, response, { bodyReadFailure: "throw" });
      } finally {
        try {
          await response.dispose();
        } catch (error) {
          // Context teardown already releases its API responses.
          if (!(error instanceof Error) || error.message !== "apiResponse.dispose: Target page, context or browser has been closed") {
            throw error;
          }
        }
      }
    },
  );
}
