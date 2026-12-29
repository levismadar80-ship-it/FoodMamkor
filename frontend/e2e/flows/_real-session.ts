/**
 * Module:   _real-session
 * Purpose:  Sign a mocked dashboard/admin spec in as a seeded demo account with
 *           a session the backend really accepts, so a signed-in call the spec
 *           did not stub can no longer end the session; and keep that real
 *           session from writing to the shared demo data.
 * Touches:  the browser context (cookies, an init script, one route). Reads the
 *           storageState files global-setup writes (e2e/.auth/<role>.json) and
 *           renews them through auth-fixture.ts (never /auth/login).
 * Does NOT: log in (global-setup does), or stub any read: the spec's own
 *           page.route stubs still decide what each screen shows. Does not
 *           touch a spec that never calls it.
 * Related:  e2e/auth-fixture.ts (fixturePath, ensureFreshFixture) ·
 *           e2e/global-setup.ts (writer) · flows/_unstubbed-me-guard.ts
 *           (guardFakeToken401, the fallback when no fixture exists) ·
 *           backend/app/auth.py _check_fingerprint (why the cookies matter).
 * guard-ok: a helper, not a spec; the specs that call it import test from
 *           _cloudinary-stub (e2e-fake-token-fixture-guard.sh).
 * History:  MEH-4707 (creation, Sapir 17/12: «תתקן בכל המקומות לפי מה
 *           שplaywright ממליצים»). MEH-4888: the page's own writes.
 *           MEH-4467: the language of the site.
 *
 * ── WHY ─────────────────────────────────────────────────────────────────────
 * Playwright's authentication guide: authenticate once in setup, save
 * storageState, reuse it, one account per role. The specs this replaces put a
 * fake "e2e-token" in localStorage; the backend answers it 401 on every
 * signed-in route (optional ones too), so each new read the app added ended
 * the session (spec 30 three times; a dozen dashboard comments). A real token
 * makes an unstubbed read return the demo account's data instead.
 *
 * ── WHY WRITES ARE BLOCKED ──────────────────────────────────────────────────
 * The fake token could never change anything; a real one can. These specs mock
 * the screen state, run in parallel on one demo account, and were never meant
 * to write. So a POST/PUT/PATCH/DELETE to /api that no spec stub answered gets
 * a 599 and fails the test naming the path. /auth/refresh is let through: it
 * is how a real session renews. /auth/logout is NOT: a real logout would revoke
 * the shared demo session for every other worker.
 *
 * ── WRITES THE PAGE SENDS BY ITSELF ─────────────────────────────────────────
 * The orders board reports, 0.8 s after a waiting order is on screen, that the
 * business saw it (lib/use-order-seen.js). No spec step causes it, so whether a
 * spec failed depended on how long it stayed (MEH-4888). It is answered here
 * and never reaches the backend. So is the site's language, sent once when an
 * account opens the site in another one (lib/account-locale.js). A path goes in PAGE_OWN_WRITES only when the
 * page sends it with no press; a write that follows a press still fails.
 *
 * ── WHY THE FALLBACK ────────────────────────────────────────────────────────
 * A local run without the DEMO_*_PASSWORD variables has no fixture. Then the
 * fake token is used as before, and guardFakeToken401 still fails the test on
 * the first silent logout. CI always has the fixtures.
 */
import fs from "node:fs";
import type { BrowserContext, Page, Route } from "@playwright/test";
import { ensureFreshFixture, fixtureExists, fixturePath } from "../auth-fixture";

export type SessionRole = "producer" | "consumer" | "admin";

const API_PATH = /\/api\//;
const REFRESH_PATH = /\/api\/auth\/refresh$/;
/** Method and path → what the real route would answer when nothing was new. */
const PAGE_OWN_WRITES = new Map<string, { json: unknown } | { status: number }>([
  ["POST /api/producers/me/product-orders/seen", { json: { seen: 0 } }],
  ["PUT /api/users/me/locale", { status: 204 }],
]);
const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const UNSTUBBED_STATUS = 599;
const FALLBACK_TOKEN = "e2e-token";

type FixtureState = {
  cookies: Parameters<BrowserContext["addCookies"]>[0];
  origins: { origin: string; localStorage: { name: string; value: string }[] }[];
};

function readFixture(role: SessionRole): { token: string; cookies: FixtureState["cookies"] } {
  const state = JSON.parse(fs.readFileSync(fixturePath(role), "utf8")) as FixtureState;
  const token = state.origins?.[0]?.localStorage?.find((e) => e.name === "token")?.value;
  if (!token) throw new Error(`[real-session] ${fixturePath(role)} carries no localStorage token`);
  return { token, cookies: state.cookies || [] };
}

function writeMessage(method: string, url: string): string {
  const { pathname, search } = new URL(url);
  return (
    `Unstubbed write from a mocked spec on a REAL demo session: ${method} ${pathname}${search}\n` +
    `  הוסיפו page.route לנתיב הזה (הספק לא אמור לשנות את נתוני הדמו).\n` +
    `  signInAs() gives this spec a session the backend accepts; an unstubbed ` +
    `write would change the shared demo account under the other workers (MEH-4707).`
  );
}

/**
 * Fails any /api write no spec stub answered, but the page's own. Registered on
 * the context, so page stubs win. Exported for its self-test.
 */
export async function blockUnstubbedWrites(context: BrowserContext): Promise<void> {
  await context.route(
    (url) => API_PATH.test(url.pathname),
    async (route: Route) => {
      const req = route.request();
      const { pathname } = new URL(req.url());
      if (READ_METHODS.has(req.method()) || REFRESH_PATH.test(pathname)) {
        await route.fallback();
        return;
      }
      const own = PAGE_OWN_WRITES.get(`${req.method()} ${pathname}`);
      if (own) {
        await route.fulfill(own);
        return;
      }
      const msg = writeMessage(req.method(), req.url());
      await route.fulfill({
        status: UNSTUBBED_STATUS,
        contentType: "application/json",
        body: JSON.stringify({ detail: msg }),
      });
      throw new Error(msg);
    },
  );
}

/**
 * Signs the page in as the seeded demo account of `role` (real token + its
 * fingerprint and refresh cookies) and blocks unstubbed writes. Call it where
 * the spec used to put "e2e-token" in localStorage, before the first goto.
 */
export async function signInAs(page: Page, role: SessionRole): Promise<void> {
  const context = page.context();
  if (!fixtureExists(role)) {
    await page.addInitScript((t) => window.localStorage.setItem("token", t), FALLBACK_TOKEN);
    return;
  }
  await ensureFreshFixture(role);
  const { token, cookies } = readFixture(role);
  await context.addCookies(cookies);
  // The token is bound to the __Secure-Fgp cookie (auth.py _check_fingerprint).
  // A browser that drops a Secure cookie (WebKit on plain http) would leave a
  // token the backend 401s: the old silent logout. Fail here instead.
  const kept = await context.cookies();
  if (cookies.some((c) => c.name === "__Secure-Fgp") && !kept.some((c) => c.name === "__Secure-Fgp")) {
    throw new Error(
      `[real-session] the browser dropped the __Secure-Fgp cookie for "${role}" ` +
        `(a Secure cookie on a non-https origin?); the token would be rejected.`,
    );
  }
  await page.addInitScript((t) => window.localStorage.setItem("token", t), token);
  await blockUnstubbedWrites(context);
}
