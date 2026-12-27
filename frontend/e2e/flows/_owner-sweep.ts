/**
 * Module:   _owner-sweep
 * Purpose:  What an owner-dashboard sweep needs, shared by the demo owner's
 *           sweep on every PR (flows/73) and the weekly sweep of every golden
 *           business type (golden/08): the page list read from the registry,
 *           the flagged pages, and the checks «settled», «failed reads».
 * Does NOT: open a page or log in; each spec does that with its own session.
 * Related:  lib/business-features.js · flows/73-owner-dashboard-sweep.spec.ts ·
 *           golden/08-owner-sweep-and-privacy.spec.ts
 * History:  MEH-4503 (moved out of flows/73 when the weekly sweep reused it).
 */
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import {
  BUSINESS_FEATURES,
  DASHBOARD_FRAME_PAGES,
  DASHBOARD_SUBPAGES,
} from "../../lib/business-features.js";
import { producerPath } from "../../lib/producer-path.js";
import { apiErrorSource } from "./_load-guard";

/** Every dashboard page an owner can open without an id in the path. */
function dashboardPages(): string[] {
  const fromTools = BUSINESS_FEATURES.map((f) => f.dashboard?.href).filter(Boolean) as string[];
  const all = [
    ...Object.keys(DASHBOARD_FRAME_PAGES),
    ...fromTools,
    ...Object.keys(DASHBOARD_SUBPAGES),
  ];
  // An id route needs a row of the owner's own; a redirect stub is not a page.
  return [...new Set(all)].filter(
    (p) => !p.includes("[") && DASHBOARD_FRAME_PAGES[p as keyof typeof DASHBOARD_FRAME_PAGES] !== "redirect → insights",
  );
}

export const PAGES = dashboardPages();

/**
 * Pages of a tool behind a build flag (`flag` in the registry), with their
 * sub-pages. With the flag off the page is notFound() by design (rescue in the
 * E2E build), so the sweep reads the flag from the build itself: the public
 * page of the same tool, gated by the same flag.
 */
export const FLAGGED: Record<string, string> = {};
for (const f of BUSINESS_FEATURES) {
  if (typeof f.flag === "function" && f.dashboard?.href) FLAGGED[f.dashboard.href] = "/rescue";
}
for (const [sub, parent] of Object.entries(DASHBOARD_SUBPAGES)) {
  if (FLAGGED[parent]) FLAGGED[sub] = FLAGGED[parent];
}

/**
 * The orders board reports the pending cards on screen on its own (MEH-4858,
 * lib/use-order-seen.js), only when the demo owner has one and it was in view
 * for 800 ms. A sweep that signs in with signInAs() answers it here, so the
 * demo order is not stamped and the spec does not fail on some runs only.
 */
export async function stubOrdersSeen(page: Page): Promise<void> {
  await page.route("**/api/producers/me/product-orders/seen", (route) => route.fulfill({ json: { seen: 0 } }));
}

export async function buildHasFlagOn(request: APIRequestContext, publicPage: string): Promise<boolean> {
  const res = await request.get(publicPage, { maxRedirects: 5 });
  return res.status() !== 404;
}

/** The path without a locale prefix, so /he/producer/x and /producer/x match. */
export const barePath = (page: Page): string => new URL(page.url()).pathname.replace(/^\/(he|en)(?=\/|$)/, "") || "/";
// REUSES: flows/25-role-reachability.spec.ts PRODUCER_NAV — only the owner
// dashboard layout renders this link.
export const OWNER_FRAME = 'a[href$="/producer/dashboard/edit"]';

/**
 * A pending order on screen tells the server it was seen (MEH-4858,
 * lib/use-order-seen.js), 800 ms after it shows: a write. A sweep only reads,
 * so it answers that write here and the shared demo orders stay unseen
 * (_real-session.ts fails any write no stub answered, MEH-4707).
 */
export async function answerOrderSeen(page: Page): Promise<void> {
  await page.route("**/api/producers/me/product-orders/seen", (route) =>
    route.request().method() === "POST" ? route.fulfill({ json: { seen: 0 } }) : route.fallback(),
  );
}

/**
 * The page's own API reads that failed while it loaded: same origin as the
 * site, path under /api/. A third-party host whose path has /api/ in it is not
 * ours. 429 is the shared CI IP hitting a rate limit (testing-specs.md), not
 * the page: it is noted on the test, never failed.
 */
/** Same-origin /api requests still out, per page (set by watchFailedReads). */
const inFlight = new WeakMap<Page, { n: number }>();

export function watchFailedReads(page: Page, origin: string): string[] {
  const failed: string[] = [];
  const out = { n: 0 };
  inFlight.set(page, out);
  const ours = (url: string): boolean => {
    const u = new URL(url);
    return u.origin === origin && u.pathname.startsWith("/api/");
  };
  page.on("request", (req) => {
    if (ours(req.url())) out.n += 1;
  });
  for (const done of ["requestfinished", "requestfailed"] as const) {
    page.on(done, (req) => {
      if (ours(req.url())) out.n -= 1;
    });
  }
  page.on("response", (res) => {
    const u = new URL(res.url());
    if (u.origin !== origin || !u.pathname.startsWith("/api/")) return;
    const s = res.status();
    const line = `${s} ${res.request().method()} ${u.pathname}`;
    if (s === 429) {
      test.info().annotations.push({ type: "rate-limited", description: line });
      return;
    }
    // 401 is the token refresh doing its job; 404 can be an honest «none yet».
    // Staging run 49813334314 (16/12): «500 GET /api/producers/me/product-orders»
    // while Railway logged every one of those requests 200; the runner's
    // next-start log had «Failed to proxy … ECONNRESET». The line names who
    // answered, so a proxy reset is not read as a backend bug (_load-guard.ts).
    if (s >= 500 || s === 403) failed.push(`${line}, answered by ${apiErrorSource(res.headers())}`);
  });
  return failed;
}

const PREVIEW = "/producer/dashboard/preview";
// MEH-4882: a practice order lives only in the tab that sent it, so the page
// opened by its address has none and goes back to the form that sends one.
const PRACTICE = "/producer/dashboard/orders/practice";
const ORDER_PREVIEW = "/producer/dashboard/orders/preview";

/** False for a page that leaves on its own when opened by its address: the
 * previews, and the practice order. */
export const staysOpen = (route: string): boolean => !route.endsWith("/preview") && route !== PRACTICE;

/**
 * Where a dashboard page ends for the owner signed in on `page`, and whether
 * that is inside the owner frame. The practice order moves to the order
 * preview; the page preview moves too (PreviewClient.jsx): an organizer goes to /producer/dashboard, an approved
 * business to her public page (/producer/{id}, which redirects to /{slug}),
 * and a business still awaiting approval stays. The owner is read from the
 * API in her own browser, so the spec does not assume the seed's status: the
 * seeded demo owner is approved, and until 15/12 the sweep passed only when
 * its path check ran before the redirect (MEH-4503).
 */
async function expectedLanding(page: Page, route: string): Promise<{ path: string; inFrame: boolean }> {
  if (route === PRACTICE) return { path: ORDER_PREVIEW, inFrame: true };
  if (route !== PREVIEW) return { path: route, inFrame: true };
  // The preview may be leaving while this runs (router.replace lands about a
  // second after «settled», measured 15/12), and a page that navigates drops
  // the evaluate: read again until one read completes.
  type Me = { id: string; slug: string | null; status: string; kind: string };
  let me: Me | null = null;
  await expect
    .poll(async () => {
      me = await page
        .evaluate(async () => {
          const res = await fetch("/api/producers/me", {
            headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
          });
          return res.ok ? ((await res.json()) as Me) : null;
        })
        .catch(() => null);
      return me !== null;
    }, { message: "GET /api/producers/me as the signed-in owner" })
    .toBe(true);
  const { id, slug, status, kind } = me as unknown as Me;
  if (kind === "organizer") return { path: "/producer/dashboard", inFrame: true };
  if (status === "approved") return { path: producerPath({ id, slug }) as string, inFrame: false };
  return { path: route, inFrame: true };
}

export async function settled(page: Page): Promise<void> {
  const main = page.locator("main").first();
  await expect(main).toBeVisible({ timeout: 20_000 });
  // A loader that never ends is a dead end too. Every loader carries one of
  // these (Skeleton.jsx sets aria-busy; route loaders data-route-loader,
  // frontend.md MEH-3878), so no copy is matched.
  // Only a loader on screen counts: a closed disclosure may hold one that
  // waits for the owner to open it (the sign-ups row of an event).
  await expect(
    main.locator('[aria-busy="true"], [data-route-loader]').filter({ visible: true }),
  ).toHaveCount(0, { timeout: 20_000 });
  // A page may still answer a read by sending the owner elsewhere (the QR
  // card's gate: router.replace after GET /producers/me). Wait until no read of
  // ours is out and the address has held for 10 frames, so a path check after
  // this sees where the page ends, not where it started.
  const out = inFlight.get(page);
  let still = 0;
  let last = page.url();
  await expect
    .poll(
      async () => {
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
        const quiet = (out?.n ?? 0) <= 0 && page.url() === last;
        still = quiet ? still + 1 : 0;
        last = page.url();
        return still;
      },
      { timeout: 20_000, intervals: [0] },
    )
    .toBeGreaterThanOrEqual(10);
}

/**
 * One page of the sweep, as the owner signed in on `page`. A page of a tool
 * behind a build flag that is off in this build must be the not-found page
 * (StatusPage eyebrow «404»; a streamed notFound() answers 200, so the status
 * code cannot tell). Any other page settles where expectedLanding() says, or
 * at `redirect` when the spec knows the page sends this owner elsewhere, with
 * no error screen. The branch lives here, not in the specs, so a spec asserts
 * unconditionally (e2e-self-skip-ratchet).
 */
export async function checkOwnerPage(
  page: Page,
  request: APIRequestContext,
  route: string,
  redirect?: string,
): Promise<void> {
  const main = page.locator("main").first();
  await page.goto(route);
  if (FLAGGED[route] && !(await buildHasFlagOn(request, FLAGGED[route]))) {
    await expect(main, `${route} with the flag off`).toContainText("404", { timeout: 20_000 });
    return;
  }
  await settled(page);
  // Still on that page, inside the owner frame. Without these a visitor who is
  // not an owner passes: she is sent elsewhere with no failed read and no
  // error text (control run 09/12 with the consumer state: 3/3 green).
  const landing = await expectedLanding(page, route);
  await expect.poll(() => barePath(page)).toBe(redirect ?? landing.path);
  // Her public page links to her editor too (the owner's edit button), so
  // the frame is only checked where she should still be in the dashboard.
  if (landing.inFrame) await expect(page.locator(OWNER_FRAME).first()).toBeAttached();
  await expect(main).not.toContainText(/משהו השתבש|שגיאה בטעינה/);
}
