import { test, expect, type Page } from "./_cloudinary-stub";
import { openInfoRow } from "../_info-rows";
import { stableCatalog } from "./_stable-catalog";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

/**
 * MEH-230 (4/7) — axe regression net: ZERO critical/serious on 6 routes
 * (moderate/minor logged, not gated). Gate scope + ignore-rule rationale:
 * docs/audits/2026-06-13-a11y.md + docs/ACCESSIBILITY.md.
 */

const GATE_IMPACTS = ["critical", "serious"] as const;

// Rule IDs reported but NOT gated. Empty since 20/12/2026 (Sapir, IS 5568 /
// WCAG AA 4.5:1): `color-contrast` is gated again. The pairs it waited on are
// fixed (BottomNav inactive label #4b4841 = 4.55, MEH-919; the dairy card and
// the image-missing placeholder, MEH-815). `link-in-text-block` left this set
// earlier (MEH-921: #1327 underlined every inline prose link).
// Keep the set, so a future exception has one place and one review.
const GATE_IGNORE_RULES = new Set<string>();

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

async function analyze(page: Page): Promise<AxeResults> {
  return new AxeBuilder({ page })
    // MEH-2517: `wcag22aa` adds exactly one rule in axe 4.13, `target-size`
    // (WCAG 2.5.8, 24px, serious). axe applies the spacing exception, so a
    // 16px link with nothing within its 24px circle passes, and two tiny
    // targets side by side fail.
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    // Map markers are scanned (20/12/2026): each business pin carries
    // role="button" + aria-label with the business name (MEH-765,
    // MapComponent.jsx), the mini maps set `title`, and a cluster's visible
    // count names it. The `.exclude(".leaflet-marker-icon")` of MEH-230 is gone.
    .analyze();
}

function gateViolations(results: AxeResults) {
  return results.violations.filter(
    (v) =>
      (GATE_IMPACTS as readonly string[]).includes(v.impact ?? "") &&
      !GATE_IGNORE_RULES.has(v.id),
  );
}

function summarize(routeLabel: string, results: AxeResults) {
  const byImpact = results.violations.reduce<Record<string, number>>((acc, v) => {
    const k = v.impact ?? "unknown";
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});
  // Visible in the Playwright `list` reporter output — useful for triaging the
  // moderate/minor backlog without failing the run.
  console.log(`[axe] ${routeLabel} →`, JSON.stringify(byImpact));
  for (const v of gateViolations(results)) {
    console.log(
      `[axe][GATE] ${routeLabel} ${v.impact} ${v.id}: ${v.help} (${v.nodes.length} node(s)) ${v.helpUrl}`,
    );
  }
}

test.describe("axe a11y net (critical/serious = 0)", () => {
  test("/", async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/", results);
    expect(gateViolations(results), "critical/serious axe violations on /").toEqual([]);
  });

  test("/producers", async ({ page }) => {
    await page.goto("/producers");
    await page.waitForLoadState("domcontentloaded");
    // Let client-fetched cards render so axe scans the loaded state, not an
    // empty shell. Graceful: continue if the staging DB has no producers.
    await page
      .locator('[data-testid="producer-card"]')
      .first()
      .waitFor({ state: "visible", timeout: 15_000 })
      .catch(() => {});
    const results = await analyze(page);
    summarize("/producers", results);
    expect(gateViolations(results), "critical/serious axe violations on /producers").toEqual([]);
  });

  test("/producer/[id]", async ({ page }) => {
    // MEH-1550: resolve the producer from the API, not from whichever card
    // renders first. The /producers feed is created_at DESC, so "first card"
    // moved onto a different business on every new approval (the MEH-1440
    // first-card-drift class) — and the previous MEH-828 predicate was
    // deliberately permissive, so a 404/redirect passed it. When the drifted
    // business failed to resolve, axe audited Next's error document and
    // reported a misleading `html-has-lang` instead of a navigation failure
    // (run 30197313235, surfaced triaging MEH-1536). Sorting by id keeps the
    // audited page stable across runs; the trade-off is that the audited
    // business is arbitrary rather than newest — stability is the point, and
    // the other gated routes already cover the shared page chrome.
    const res = await page.request.get("/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    // MEH-3845: never another run's temporary business (_stable-catalog.ts).
    const producers = stableCatalog((await res.json()) as Array<{ id: string; name?: string; lat?: number | null; lng?: number | null; has_physical_location?: boolean | null; locations?: unknown[] | null }>);
    if (producers.length === 0) {
      // test.skip(condition, ...) throws to abort the test — no return needed.
      test.skip(true, "No producers in the feed — staging DB may be empty");
    }
    // Among them, the business with the most points on its map (23/12): pins of
    // close points are what covered each other, and most businesses have one.
    const points = (p: { locations?: unknown[] | null }) => p.locations?.length ?? 0;
    const target = producers
      .filter((p) => p.lat != null && p.lng != null && p.has_physical_location !== false)
      .sort((a, b) => points(b) - points(a) || String(a.id).localeCompare(String(b.id)))[0];
    expect(target, "no business in the feed has a point on the map").toBeTruthy();

    await page.goto(`/producer/${target.id}`);
    await page.waitForLoadState("domcontentloaded");
    // MEH-1550 guard — MUST precede the h1 assertion and the scan. Next renders
    // its error document as <html id="__next_error__"> WITH its own <h1>, so
    // the h1 check cannot tell a real detail page from a failed navigation.
    // Asserting the error boundary is absent turns that case into an explicit
    // navigation failure instead of a bogus a11y violation.
    await expect(
      page.locator("#__next_error__"),
      `navigation failed — /producer/${target.id} rendered Next's error page, not a producer detail`,
    ).toHaveCount(0);
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    // The map's pins are part of the scan. The map arrives after the page, so a
    // scan that did not wait saw them only sometimes (failed once and passed on
    // retry, 23/12).
    const pins = page.locator(".leaflet-container .leaflet-marker-icon");
    // On a phone the map draws once its row is opened.
    await openInfoRow(page, "location");
    // No scrolling to it: the sticky header would then cover part of the map, and
    // axe counts what lies under it as too small to press.
    await expect(pins.first()).toBeVisible({ timeout: 20_000 });
    // Opening the row scrolled to it; back to the top for the same reason.
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const results = await analyze(page);
    summarize("/producer/[id]", results);
    expect(gateViolations(results), "critical/serious axe violations on /producer/[id]").toEqual([]);
  });

  test("/map", async ({ page }) => {
    await page.goto("/map");
    await page.waitForLoadState("domcontentloaded");
    // Leaflet builds the map container in a useEffect; wait for it so axe scans
    // the rendered map, not an empty container. Graceful on slow init.
    await page
      .locator(".leaflet-container")
      .first()
      .waitFor({ timeout: 20_000 })
      .catch(() => {});
    const results = await analyze(page);
    summarize("/map", results);
    expect(gateViolations(results), "critical/serious axe violations on /map").toEqual([]);
  });

  test("/login", async ({ page }) => {
    await page.goto("/login");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/login", results);
    expect(gateViolations(results), "critical/serious axe violations on /login").toEqual([]);
  });

  test("/register", async ({ page }) => {
    await page.goto("/register");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/register", results);
    expect(gateViolations(results), "critical/serious axe violations on /register").toEqual([]);
  });
});

// MEH-921 — extend the MEH-230 net to the public guest routes surfaced by
// the 2026-06-23 staging axe audit (the net previously covered only 6 routes, so
// the contact/landmark/contrast backlog accumulated unguarded). Same gate.
// These routes' remaining serious hits were link-in-text-block (now fixed +
// gated, #1327) + color-contrast (still ignored) + landmark (moderate, not
// gated), so they pass the gate. /contact graduated in the ratchet — its label
// crit (#1322) + link-in-text (#1327) are fixed (post-merge axe = 0).
//
// MEH-1957 — /events and /search GRADUATE into the gate. Both were held out by
// a named open defect; both defects are gone, measured before adding them
// rather than assumed:
//   /events  — held out for `aria-required-children` (critical, MEH-858
//              tablist follow-up). Scanned populated (3 seeded events, 4 tabs,
//              2 tablists rendered): 0 violations, mobile + desktop. Scanning
//              it EMPTY would have proved nothing — an unrendered tablist
//              cannot trip a children rule — so the seeded state is the one
//              that counts.
//   /search  — held out for `document-title` (serious). The route now titles
//              itself «תוצאות חיפוש | מהמקור»: 0 violations, both viewports.
// Both were re-verified red-by-construction (inject the old defect → the gate
// fails; remove it → passes), so this is a graduation on evidence and not a
// lifted quarantine. Runs pasted in the PR body.
const EXTENDED_PUBLIC_ROUTES = [
  "/contact",
  "/events",
  "/about",
  "/about/process",
  "/about/for-businesses",
  "/about/for-businesses/guides",
  "/about/for-businesses/guides/business-story",
  "/accessibility",
  "/terms",
  "/privacy",
  "/group-buys",
  "/experiences",
  "/forgot-password",
  "/register/producer",
];

test.describe("axe a11y net — extended public routes (MEH-921)", () => {
  for (const route of EXTENDED_PUBLIC_ROUTES) {
    test(route, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("domcontentloaded");
      // Graceful readiness: wait for an h1 if the route has one, but don't
      // hard-fail as a 20s timeout when it doesn't (e.g. a form page) — axe
      // still scans the rendered DOM, and a real failure reads as an axe
      // violation, not a misleading locator timeout. Mirrors the /producers
      // wait above.
      // Conscious trade-off (vs the hard expect() on the 6 original routes):
      // if one of these routes is removed it falls through to [slug] →
      // notFound(), which today soft-404s to an axe-clean page (200) and would
      // pass silently. A status guard can't catch it yet — see MEH-918:
      // unmatched routes still return 200, so a removed route renders an
      // axe-clean page. Tighten this wait to a hard assert once MEH-918 lands.
      await page
        .locator("h1")
        .first()
        .waitFor({ state: "visible", timeout: 20_000 })
        .catch(() => {});
      const results = await analyze(page);
      summarize(route, results);
      expect(
        gateViolations(results),
        `critical/serious axe violations on ${route}`,
      ).toEqual([]);
    });
  }
  // MEH-3351: the pages a business lands on at launch (outreach links point at
  // /join, then /join/pricing). Written before the a11y net reached them and
  // never scanned. Same gate, same ignores. /rescue is not here: the E2E build
  // runs with NEXT_PUBLIC_RESCUE_BAGS_ENABLED off, so the page is a 404 there.
  for (const [route, ready] of [
    ["/join", "h1"],
    ["/join/pricing", "h1"],
    ["/join/orders", "h1"],
    // MEH-4316: /join/rescue is off in the E2E build, like /rescue.
    ["/join/group-buys", "h1"],
    // MEH-4024: the full tool list, moved off /join.
    ["/join/tools", "h1"],
    // MEH-4407: the presence check (its intro; the result is a client step).
    ["/join/check", "h1"],
  ] as const) {
    test(route, async ({ page }) => {
      await page.goto(route);
      await page.waitForLoadState("domcontentloaded");
      await expect(page.locator(ready).first()).toBeVisible({ timeout: 20_000 });
      const results = await analyze(page);
      summarize(route, results);
      expect(gateViolations(results), `critical/serious axe violations on ${route}`).toEqual([]);
    });
  }
});

// MEH-3539 — the screens behind login were never scanned: the owner's
// dashboard, the admin panel and the consumer's own pages. Same gate, same
// ignores, one describe per role on that role's storageState (global-setup).
// Baseline measured on staging 20/11/2026 before this block was added: 0
// critical/serious on all eight routes, with a control (an injected unnamed
// <button> → 1 `button-name` violation) proving axe ran on the rendered page.
// Admin routes are scanned at the phone width too: «נבדק בנייד» covers /admin
// (MEH-2426), and the mobile project runs this file.
const AUTHED_ROUTES = {
  producer: ["/producer/dashboard", "/producer/dashboard/edit", "/settings"],
  admin: ["/admin", "/admin/producers", "/admin/reviews"],
  consumer: ["/favorites", "/settings"],
} as const;

const AUTHED_PASSWORD_ENV = {
  producer: "DEMO_OWNER_PASSWORD",
  admin: "DEMO_ADMIN_PASSWORD",
  consumer: "DEMO_CONSUMER_PASSWORD",
} as const;

for (const role of Object.keys(AUTHED_ROUTES) as (keyof typeof AUTHED_ROUTES)[]) {
  test.describe(`axe a11y net — signed in as ${role} (MEH-3539)`, () => {
    // REUSES: flows/25-role-reachability.spec.ts skipUnlessProvisioned — skip
    // only when the fixture is missing AND the password is unset, so a set
    // password with a missing fixture still fails loud.
    const fixture = `e2e/.auth/${role}.json`;
    test.skip(
      !fs.existsSync(path.join(__dirname, "..", ".auth", `${role}.json`)) &&
        !process.env[AUTHED_PASSWORD_ENV[role]],
      `no ${fixture} and ${AUTHED_PASSWORD_ENV[role]} is unset — global-setup provisions no ${role} login here`,
    );
    test.use({ storageState: fixture });

    for (const route of AUTHED_ROUTES[role]) {
      test(route, async ({ page }) => {
        await page.goto(route);
        await page.waitForLoadState("domcontentloaded");
        // Signed in, not bounced: a scan of /login would pass and prove nothing.
        await expect(page).not.toHaveURL(/\/login(\/|$|\?)/);
        await expect(page.locator("h1, h2").first()).toBeVisible({ timeout: 20_000 });
        // The pages bounce to /login client-side, after domcontentloaded, and
        // /login has its own <h1> — so re-check once the heading is up, and
        // require the JWT the storageState injects (REUSES:
        // flows/25-role-reachability.spec.ts assertAuthenticated, MEH-1599).
        await expect(page).not.toHaveURL(/\/login(\/|$|\?)/);
        const token = await page.evaluate(() => localStorage.getItem("token"));
        expect(token, `${role} storageState must carry a JWT`).toBeTruthy();
        const results = await analyze(page);
        summarize(`${role} ${route}`, results);
        expect(
          gateViolations(results),
          `critical/serious axe violations on ${route} (${role})`,
        ).toEqual([]);
      });
    }
  });
}
