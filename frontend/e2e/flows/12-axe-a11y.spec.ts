import { test, expect, type Page } from "./_cloudinary-stub";
import { openInfoRow } from "../_info-rows";
import { stableCatalog } from "./_stable-catalog";
import AxeBuilder from "@axe-core/playwright";
import { EXAMPLE, EXAMPLE_LINKS, OWN_TEST, PREVIEW_PAGE, REDIRECTS, pagesOf, type Role, type ScanEntry } from "../axe-routes";
import { SIGNED_IN_ROLES, keepRefreshedSession, notProvisioned, resolvePath, sessionOf } from "./_every-page";
import { readList } from "./_list-read";
import { againstItsLanguage } from "./_text-direction";

/**
 * MEH-230 (4/7) — axe regression net: ZERO critical/serious on every page
 * of ../axe-routes.ts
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

// MEH-4467: gated whatever axe calls their impact («moderate»). They are best
// practice, not a WCAG failure, and they decide whether someone who moves by
// heading can find the list and the title. On 24/12 19 pages failed the first
// one and nothing said so, because only the impact was read.
const GATE_ALWAYS = ["heading-order", "page-has-heading-one"];

type AxeResults = Awaited<ReturnType<AxeBuilder["analyze"]>>;

async function analyze(page: Page): Promise<AxeResults> {
  return new AxeBuilder({ page })
    // Before withTags, which keeps `rules` and adds the tag list to it.
    .options({ rules: Object.fromEntries(GATE_ALWAYS.map((id) => [id, { enabled: true }])) })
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
      (GATE_ALWAYS.includes(v.id) || (GATE_IMPACTS as readonly string[]).includes(v.impact ?? "")) &&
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

const ownTests = new Set<string>();
/** A page with its own readiness wait; see OWN_TEST in ../axe-routes.ts. */
function own(route: string): string {
  ownTests.add(route);
  return route;
}

test.describe("axe a11y net (critical/serious = 0)", () => {
  test(`${own("/")}`, async ({ page }) => {
    await page.goto("/");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/", results);
    expect(gateViolations(results), "critical/serious axe violations on /").toEqual([]);
  });

  test(`${own("/producers")}`, async ({ page }) => {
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

  test(`${own("/producer/[id]")}`, async ({ page }) => {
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
    const res = await readList(page.request, "/api/producers");
    expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
    // MEH-3845: never another run's temporary business (_stable-catalog.ts).
    const producers = stableCatalog((await res.json()) as Array<{ id: string; slug?: string | null; name?: string; lat?: number | null; lng?: number | null; has_physical_location?: boolean | null; locations?: unknown[] | null }>);
    if (producers.length === 0) {
      // test.skip(condition, ...) throws to abort the test — no return needed.
      test.skip(true, "No producers in the feed — staging DB may be empty");
    }
    // Among them, the business with the most points on its map (23/12): pins of
    // close points are what covered each other, and most businesses have one.
    const points = (p: { locations?: unknown[] | null }) => p.locations?.length ?? 0;
    const target = producers
      .filter((p) => p.lat != null && p.lng != null && p.has_physical_location !== false)
      .sort((a, b) => points(b) - points(a) || (a.slug || a.id).localeCompare(b.slug || b.id))[0];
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

  test(`${own("/map")}`, async ({ page }) => {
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

  test(`${own("/login")}`, async ({ page }) => {
    await page.goto("/login");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/login", results);
    expect(gateViolations(results), "critical/serious axe violations on /login").toEqual([]);
  });

  test(`${own("/register")}`, async ({ page }) => {
    await page.goto("/register");
    await page.waitForLoadState("domcontentloaded");
    await expect(page.locator("h1").first()).toBeVisible({ timeout: 20_000 });
    const results = await analyze(page);
    summarize("/register", results);
    expect(gateViolations(results), "critical/serious axe violations on /register").toEqual([]);
  });
});

// A page on OWN_TEST counts as scanned in AxeRouteCoverage.test.js, so losing
// its test here must fail and not go quiet.
const untested = OWN_TEST.filter((route) => !ownTests.has(route));
if (untested.length > 0) throw new Error(`axe-routes OWN_TEST names pages with no test here: ${untested.join(", ")}`);

// MEH-921 → MEH-4467: every other page. Which pages, and why a page is left
// out, is one list (../axe-routes.ts); AxeRouteCoverage.test.js fails a PR
// whose new page is not in it. The measurements behind each earlier addition
// (MEH-921, 1957, 3351, 3539) are in docs/ACCESSIBILITY.md and git history.

/** Map pins of one business may overlap (WCAG 2.5.8 «Essential»); nothing else may. */
function withoutPins(results: AxeResults): AxeResults {
  const violations = results.violations
    .map((v) =>
      v.id === "target-size"
        ? { ...v, nodes: v.nodes.filter((n) => !n.html.includes("leaflet-marker-icon")) }
        : v,
    )
    .filter((v) => v.nodes.length > 0);
  return { ...results, violations };
}

/** Open the page, prove it is the page and not an error or a redirect, scan. */
async function expectCleanScan(page: Page, entry: ScanEntry, label: string) {
  const target = await resolvePath(page, entry);
  const res = await page.goto(target);
  // A page that moved or 404s would scan clean and prove nothing.
  expect(res?.status(), `${target} answers 200`).toBe(200);
  // The page's own title, not any heading: the footer's h2 is there while
  // /oauth/authorize still shows its loader, and that scan found no h1 (24/12).
  // By role, not by tag: a status page with one sentence and no title marks that
  // sentence as the level 1 heading (StatusPage, /owner-invite with no link).
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first(), `${target} shows its title (h1)`).toBeVisible({ timeout: 20_000 });
  // The title is up before the rows: scan the loaded page, not its skeleton.
  await expect(page.locator('[aria-busy="true"]:visible'), `${target} finishes loading`).toHaveCount(0, { timeout: 20_000 });
  // Waited for: a link page takes its token out of the address after it is up.
  const lands = entry.lands ?? new URL(target, page.url()).pathname;
  await expect.poll(() => new URL(page.url()).pathname.replace(/^\/he(?=\/|$)/, "")).toBe(lands);
  const raw = await analyze(page);
  const results = entry.pinsMayOverlap ? withoutPins(raw) : raw;
  summarize(label, results);
  expect(gateViolations(results), `critical/serious axe violations on ${label}`).toEqual([]);
  // Not axe: read here because the page is open and loaded, so it costs no visit.
  expect(await againstItsLanguage(page), `text laid out against its own language on ${label}`).toEqual([]);
  for (const tab of entry.tabs ?? []) {
    await page.locator(`#${tab}`).click();
    await expect(page.locator(`#${tab}`)).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[aria-busy="true"]:visible')).toHaveCount(0, { timeout: 20_000 });
    expect(gateViolations(await analyze(page)), `critical/serious axe violations on ${label} #${tab}`).toEqual([]);
  }
}

/**
 * A page that only sends the visitor on has nothing to scan; a link that lands
 * on the wrong page, or on a 404, would still go unseen.
 */
const redirectsOf = (role: Role) => Object.entries(REDIRECTS).filter(([, entry]) => entry.role === role);

async function expectSentOn(page: Page, address: string, to: string) {
  const res = await page.goto(address);
  expect(res?.status(), `${to} answers 200`).toBe(200);
  await expect(page).toHaveURL((url) => url.pathname.replace(/^\/he(?=\/|$)/, "") === to);
  await expect(page.getByRole("heading", { level: 1 }).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
}

test.describe("axe a11y net — public pages", () => {
  for (const [route, { from, to }] of redirectsOf("guest")) {
    test(`an old address: ${route} opens ${to}`, ({ page }) => expectSentOn(page, from ?? route, to));
  }
  for (const entry of pagesOf("guest")) {
    test(entry.route, entry.details ?? {}, async ({ page }) => {
      await expectCleanScan(page, entry, entry.route);
    });
  }
});

for (const role of SIGNED_IN_ROLES) {
  test.describe(`axe a11y net — signed in as ${role} (MEH-3539)`, () => {
    const reason = notProvisioned(role);
    test.skip(reason !== null, reason ?? "");
    // Read for every test, so a session refreshed by an earlier one is used.
    test.use({ storageState: async ({}, use) => use(sessionOf(role)) });

    for (const [route, { from, to }] of redirectsOf(role)) {
      test(`an old address: ${route} opens ${to}`, async ({ page }) => {
        await expectSentOn(page, from ?? route, to);
        await keepRefreshedSession(page, role);
      });
    }

    for (const entry of pagesOf(role)) {
      test(entry.route, entry.details ?? {}, async ({ page }) => {
        // A bounced session lands on /login, which the address check in expectCleanScan()
        // refuses; the JWT the storageState injects is the second proof
        // (REUSES: flows/25-role-reachability.spec.ts assertAuthenticated).
        await expectCleanScan(page, entry, `${role} ${entry.route}`);
        const token = await page.evaluate(() => localStorage.getItem("token"));
        expect(token, `${role} storageState must carry a JWT`).toBeTruthy();
        await keepRefreshedSession(page, role);
      });
    }
  });
}

// The demo owner's business is approved, and an approved owner is sent on to
// the real page, so the preview needs an owner who still waits.
// Her password is set by backend/scripts/example_links.py, so like the pages of
// EXAMPLE_PAGES the test is there only in a run that made the examples.
if (Object.keys(EXAMPLE_LINKS).length > 0) {
  test(PREVIEW_PAGE.route, EXAMPLE, async ({ page }) => {
    const login = await page.request.post("/api/auth/login", { data: { email: PREVIEW_PAGE.as, password: process.env.DEMO_OWNER_PASSWORD } });
    expect(login.ok(), `${PREVIEW_PAGE.as} signs in`).toBe(true);
    const { access_token: token } = (await login.json()) as { access_token: string };
    await page.addInitScript((t) => localStorage.setItem("token", t), token);
    await expectCleanScan(page, PREVIEW_PAGE, PREVIEW_PAGE.route);
    await expect(page.getByTestId("producer-page-preview")).toBeVisible();
  });
}
