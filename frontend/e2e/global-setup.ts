/**
 * MEH-1241 / MEH-1528: Playwright globalSetup — provision authenticated
 * storageState for the seeded QA accounts (producer + consumer + admin) so
 * specs behind login run without per-spec login code.
 *
 * The app stores its JWT in localStorage["token"] (lib/auth-context.js), so each
 * role's storageState injects the access_token there for the target origin (plus
 * any refresh cookie captured from the login response).
 *
 * Emails are code constants; passwords come from env — the SAME names as the
 * Railway staging backend + GitHub secrets: DEMO_OWNER_PASSWORD /
 * DEMO_CONSUMER_PASSWORD / DEMO_ADMIN_PASSWORD (MEH-1528). Output:
 * e2e/.auth/{producer,consumer,admin}.json — one file per role, never shared —
 * which is GITIGNORED (each file embeds a live JWT — never commit it).
 * Passwords/tokens are never logged.
 *
 * Target gating:
 *   - Local target + NO DEMO_*_PASSWORD set → skip (the default flows suite is
 *     unauthenticated); a spec that opts into a role's storageState then fails
 *     loudly on the missing file.
 *   - Local target WITH the passwords set (MEH-1528: a seeded local full stack)
 *     → provision all three roles — enables the role-reachability proof specs
 *     to run end-to-end locally.
 *   - Remote (staging/preview) target → always provision; a missing password
 *     env var or a missing Vercel bypass secret THROWS (never a silent skip).
 *
 * Usage in a spec:
 *   import { test } from "@playwright/test";
 *   test.use({ storageState: "e2e/.auth/admin.json" });
 *
 * MEH-1858: the SMOKE_ADMIN_* account (a disposable-producer lifecycle admin,
 * still a DIFFERENT identity from this file's demo-admin) is provisioned here
 * too, as smoke-admin.json. flows/19, 20 and 22 used to log it in separately —
 * three logins for one identity against a 5/minute per-IP limit. It is
 * `optional`: unset credentials skip the fixture rather than throw, because
 * those three specs gate on the same env vars.
 */
import { request, type FullConfig } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { loginFailureMessage, withRateLimitRetry } from "./login-retry";
import { goldenOnly } from "./golden-selection";
import { webkitTlsEnabled, WEBKIT_TLS_URL } from "./webkit-tls";
// Plain .mjs helper, shared with the QA scripts (MEH-3607).
import { fetchBypassCookie } from "./_bypass-scope.mjs";
import { ensureLiveGroupBuy } from "./live-group-buy";

type Role = {
  name: string;
  /** Code constant, for the seeded demo accounts. Mutually exclusive with emailEnv. */
  email?: string;
  /** Env-supplied address, for accounts whose identity is not a repo constant. */
  emailEnv?: string;
  passwordEnv: string;
  /**
   * Missing credentials skip this role instead of throwing. ONLY for roles whose
   * consuming specs already `test.skip` on the same env vars — elsewhere a silent
   * skip would hide real provisioning breakage, the failure MEH-999 exists to
   * prevent.
   */
  optional?: boolean;
};

// MEH-1528: three roles, one storageState file each (never shared) — the proof
// specs (e2e/flows/25-role-reachability) assert admin reaches /admin and the
// owner/consumer do not, which only holds if each role has its OWN login.
// `name` is the app's role vocabulary → file name: producer.json (the
// demo-owner, whose role IS "producer"), consumer.json, admin.json. Passwords
// are read from env at setup time only; emails are code constants matching
// backend/scripts/seed_demo_business.py.
const ROLES: Role[] = [
  { name: "producer", email: "demo-owner@example.com", passwordEnv: "DEMO_OWNER_PASSWORD" },
  { name: "consumer", email: "demo-consumer@example.com", passwordEnv: "DEMO_CONSUMER_PASSWORD" },
  { name: "admin", email: "demo-admin@example.com", passwordEnv: "DEMO_ADMIN_PASSWORD" },
  // MEH-1858: a rate-limit fix, not a tidy-up. /auth/login is 5/minute per IP
  // (auth.py:999, slowapi default key_func — no email component) and one Actions
  // runner is one IP for the whole suite. Specs 19, 20 and 22 each logged in as
  // this SAME account, spending three of the five permits on one identity before
  // any assertion ran; the overflow surfaced as a 20s timeout in spec 25.
  // Provisioned once here instead. Two logins stay: 22's persona (the account
  // does not exist until the test creates it) and 25's form login (that spec's
  // subject IS the login screen).
  {
    name: "smoke-admin",
    emailEnv: "SMOKE_ADMIN_EMAIL",
    passwordEnv: "SMOKE_ADMIN_PASSWORD",
    optional: true,
  },
];

export const AUTH_DIR = path.join(__dirname, ".auth");
// MEH-3629: the default storageState of every spec (playwright.config.ts).
// Remote target: holds Vercel's host-only `_vercel_jwt` bypass cookie, so the
// browser never sends the secret, which `extraHTTPHeaders` sent to every host
// a page loads. Local target: an empty state.
export const BYPASS_STATE = path.join(AUTH_DIR, "bypass.json");

type Cookie = Awaited<ReturnType<Awaited<ReturnType<typeof request.newContext>>["storageState"]>>["cookies"][number];

async function writeBypassState(baseURL: string): Promise<Cookie[]> {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  let cookies: Cookie[] = [];
  const remote = !/\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(baseURL);
  // The WebKit TLS proxy browses a local origin; it needs no bypass.
  if (remote && !webkitTlsEnabled()) {
    const secret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_BYPASS_SECRET || "";
    if (!secret) {
      throw new Error(
        `[global-setup] ${baseURL} is behind Vercel Deployment Protection and ` +
          "VERCEL_AUTOMATION_BYPASS_SECRET is not set: every page would be the SSO wall.",
      );
    }
    const api = await request.newContext({ ignoreHTTPSErrors: true });
    try {
      await fetchBypassCookie(api, baseURL, secret);
      cookies = (await api.storageState()).cookies;
    } finally {
      await api.dispose();
    }
  }
  fs.writeFileSync(BYPASS_STATE, JSON.stringify({ cookies, origins: [] }, null, 2));
  return cookies;
}

export default async function globalSetup(config: FullConfig): Promise<void> {
  const bypassCookies = await writeBypassState(
    config.projects[0]?.use?.baseURL ||
      process.env.PLAYWRIGHT_BASE_URL ||
      process.env.TEST_URL ||
      "http://localhost:3000",
  );
  // MEH-2897: a `--project=golden` run logs in its own seven personas
  // (e2e/golden/session.ts) and reads none of the demo-role files. Provisioning
  // them anyway would spend 3–4 of the 5/minute per-IP login permits before the
  // first persona (anchor plan §E2). Any other selection is unchanged.
  if (goldenOnly(process.argv)) {
    console.warn(
      "[global-setup] golden-only run — skipping the demo-role fixtures; " +
        "the golden specs log in their own personas.",
    );
    return;
  }
  const baseURL =
    config.projects[0]?.use?.baseURL ||
    process.env.PLAYWRIGHT_BASE_URL ||
    process.env.TEST_URL ||
    "http://localhost:3000";

  const isLocal = /\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(baseURL);
  // REQUIRED roles only. Counting the optional smoke-admin would let a local run
  // with just SMOKE_ADMIN_PASSWORD set fall past the unauthenticated skip and
  // then throw on DEMO_OWNER_PASSWORD — turning a deliberate skip into a hard
  // failure over a variable this gate was never about.
  const anyPasswordSet = ROLES.some((r) => !r.optional && !!process.env[r.passwordEnv]);

  // A purely-local run with NO QA passwords set is the default UNAUTHENTICATED
  // suite — skip provisioning (a spec that opts into a role's storageState then
  // fails loudly on the missing file). MEH-1528: when the passwords ARE set
  // against a local target (a seeded local full stack — the end-to-end
  // verification path), we DO provision so the role-reachability proof specs
  // run locally. Remote targets always provision (seeded on staging).
  if (isLocal && !anyPasswordSet) {
    console.warn(
      `[global-setup] baseURL=${baseURL} is local and no DEMO_*_PASSWORD is set ` +
        `— skipping QA auth fixtures (the default flows suite is unauthenticated). ` +
        `Seed a local DB + export the DEMO_*_PASSWORD vars, or run against ` +
        `TEST_URL=staging, to provision producer/consumer/admin storageState.`,
    );
    return;
  }

  // MEH-1241: a remote staging/preview target sits behind Vercel Deployment
  // Protection — the login request needs the automation-bypass header or it
  // 302s to the Vercel SSO wall (vercel.com/sso-api) and never reaches the
  // backend. A LOCAL target needs no header (bypassSecret stays ""); a REMOTE
  // target with the secret missing is a hard error (fail loud, never silent).
  const bypassSecret = isLocal
    ? ""
    : process.env.VERCEL_AUTOMATION_BYPASS_SECRET || process.env.VERCEL_BYPASS_SECRET || "";
  if (!isLocal && !bypassSecret) {
    throw new Error(
      `[global-setup] ${baseURL} is a remote target behind Vercel Deployment ` +
        `Protection, but VERCEL_AUTOMATION_BYPASS_SECRET is not set — the login ` +
        `request would 302 to the Vercel SSO wall. Export it (Vercel → Settings ` +
        `→ Deployment Protection → Protection Bypass for Automation).`,
    );
  }

  fs.mkdirSync(AUTH_DIR, { recursive: true });
  // MEH-3153: the WebKit run browses over the HTTPS proxy, so its token must
  // sit in THAT origin's localStorage; the login request itself stays on baseURL.
  // Valid for a WebKit-only invocation (the nightly runs --project=webkit-iphone13);
  // a Chromium project in the same PW_WEBKIT=1 run would find its token missing.
  const origin = webkitTlsEnabled() ? WEBKIT_TLS_URL : new URL(baseURL).origin;

  for (const role of ROLES) {
    const password = process.env[role.passwordEnv];
    const email = role.email ?? process.env[role.emailEnv as string];
    if (role.optional && (!password || !email)) {
      console.warn(
        `[global-setup] ${role.emailEnv}/${role.passwordEnv} not set — skipping the ` +
          `${role.name} fixture. Specs 19/20/22 gate on the same vars and will skip.`,
      );
      continue;
    }
    if (!password) {
      throw new Error(
        `[global-setup] ${role.passwordEnv} is not set — cannot provision the ` +
          `${role.name} storageState against ${baseURL}. Set it (GitHub secret / ` +
          `local env), or run only unauthenticated specs.`,
      );
    }
    // Named `ctx` (not `api`) so the API-contract audit — which greps for
    // `api.<method>(` call sites — doesn't misread this raw, /api-prefixed
    // Playwright request as an app api-client call (MEH-1241).
    const ctx = await request.newContext({
      baseURL,
      ignoreHTTPSErrors: true,
      // Bypass Vercel Deployment Protection on the login POST (value from env
      // — never logged, never committed). Omitted entirely on a local target.
      extraHTTPHeaders: bypassSecret ? { "x-vercel-protection-bypass": bypassSecret } : {},
    });
    // MEH-2895: a 429 (the 5/minute per-IP limit, spent by another suite in the
    // same minute) or a full server's 503 is waited out and retried; every other
    // status returns on the first attempt and is judged below exactly as before.
    const { response: res, attempts } = await withRateLimitRetry(
      () => ctx.post("/api/auth/login", { data: { email, password } }),
      {
        onRetry: ({ attempt, waitMs, status }) =>
          console.warn(
            `[global-setup] login for ${role.name} got HTTP ${status} (attempt ${attempt}) — ` +
              `waiting ${Math.round(waitMs / 1000)}s before the next try.`,
          ),
      },
    );
    if (!res.ok()) {
      throw new Error(
        loginFailureMessage(role.name, String(email), baseURL, res.status(), attempts),
      );
    }
    const { access_token: accessToken } = await res.json();
    if (!accessToken) {
      throw new Error(`[global-setup] login for ${role.name} returned no access_token.`);
    }
    // MEH-4065: the demo group buy expires every 14 days and nothing on staging
    // reseeds it. Refill it as the owner, in this context (the token's
    // fingerprint is this context's), before the state is captured.
    if (role.name === "producer") await ensureLiveGroupBuy(ctx, accessToken);
    // Capture refresh cookie(s) from the login response, then inject the JWT into
    // localStorage where the SPA reads it (lib/auth-context.js).
    const state = await ctx.storageState();
    await ctx.dispose();
    // MEH-3629: a role's state replaces the default one, so it carries the
    // bypass cookie too.
    state.cookies = [...state.cookies, ...bypassCookies];
    state.origins = [
      {
        origin,
        localStorage: [
          { name: "token", value: accessToken },
          // MEH-1241: seed cookie consent so CookieBanner never renders in
          // authenticated specs. It reads localStorage["cookieConsent"] ∈
          // {"all","essential"} (CookieBanner.jsx:26) and shows on any fresh
          // context otherwise. Its role="dialog" ("הסכמה לעוגיות") otherwise
          // collides with every other dialog locator (strict-mode violation) —
          // the systemic root of the MEH-1228 spec failure. Product-side fix
          // (role="region") is separate: MEH-1262.
          { name: "cookieConsent", value: "essential" },
        ],
      },
    ];
    fs.writeFileSync(path.join(AUTH_DIR, `${role.name}.json`), JSON.stringify(state, null, 2));
    console.log(`[global-setup] wrote ${role.name} storageState (${email}).`);
  }
}
