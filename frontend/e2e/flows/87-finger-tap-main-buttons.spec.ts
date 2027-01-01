import type { Page, Route } from "@playwright/test";
import { test, expect } from "./_cloudinary-stub";

/**
 * MEH-4467 — the main phone buttons answer a FINGER, once the page is ready and
 * also when the tap came before the page's scripts.
 *
 * Why a file of its own: Playwright's click() is a mouse press even at phone
 * width, and it waits until a button is enabled. `touchscreen.tap` sends touch
 * events at a point, like a finger. Measured 23/12 on a production build: a tap
 * made before the scripts arrived was lost on every one of these buttons.
 *
 * A button is here when it only opens something. One that saves or sends (the
 * heart) is not replayed on purpose: lib/prehydration-tap-inline.js.
 * page.route only holds the page's own scripts back; no API answer is replaced.
 */
const PLACE = '[role="radiogroup"][aria-label="איך מקבלים?"]';
const SEARCH = '[data-testid="header-search-sheet"]';
const CATEGORY = '[data-testid="producers-category-row"] button';
const BUTTONS: { name: string; route: string; button: string; opens: string }[] = [
  { name: "home place", route: "/", button: '[data-testid="home-entry-location"]', opens: PLACE },
  { name: "home search", route: "/", button: '[data-testid="home-search-entry"]', opens: SEARCH },
  { name: "account tab", route: "/", button: '[data-testid="bottom-nav"] button[aria-haspopup="dialog"]', opens: '[data-testid="account-sheet-close"]' },
  { name: "home categories", route: "/", button: '[data-testid="home-all-categories-tile"]', opens: '[data-testid="home-category-directory-grid"]' },
  { name: "list place", route: "/producers", button: '[data-testid="header-discovery-location"]', opens: '[role="dialog"][aria-labelledby="location-modal-title"]' },
  { name: "list category", route: "/producers", button: `${CATEGORY}[aria-pressed="false"]`, opens: `${CATEGORY}[aria-pressed="true"]:not(:first-of-type)` },
  { name: "page search", route: "/about", button: '[data-testid="header-search-mobile"]', opens: SEARCH },
  { name: "404 search", route: "/no-such-page/at-all", button: '[data-testid="header-search-mobile"]', opens: SEARCH },
  { name: "map key", route: "/map", button: '[data-testid="map-key-toggle-mobile"]', opens: '[data-testid="map-key-panel"]' },
];

/** GET /producers is 120 a minute per IP and the PR burn-in repeats a changed
 * spec ×10. REUSES: 49-saved-city-no-flip.spec.ts LIST_REPEATS. */
const LIST_REPEATS = 3;

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test.beforeEach(async ({ page }, testInfo) => {
  // eslint-disable-next-line playwright/no-skipped-test -- by project name only: a finger on phone buttons has no desktop case
  test.skip(testInfo.project.name === "desktop", "phone buttons");
  // eslint-disable-next-line playwright/no-skipped-test -- by repeat number only: the first LIST_REPEATS runs always execute
  test.skip(testInfo.repeatEachIndex >= LIST_REPEATS, "the list has a per-minute limit");
  await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
});

/** A finger at the middle of the button; fails when something else is on top of it there. */
async function fingerTap(page: Page, selector: string) {
  const button = page.locator(`${selector}:visible`).first();
  await expect(button).toBeVisible({ timeout: 20_000 });
  await button.scrollIntoViewIfNeeded(); // «כל הקטגוריות» ends a row that scrolls sideways
  const at = await button.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const x = r.x + r.width / 2;
    const y = r.y + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const owned = Object.keys(el).some((k) => k.startsWith("__reactProps$"));
    return { x, y, owned, hit: el.contains(top) };
  });
  expect(at.hit, "another element covers the button").toBe(true);
  await page.touchscreen.tap(at.x, at.y);
  return at.owned;
}

/** Opens the page with its scripts held back and taps; the returned function lets them in. */
async function tapBeforeScripts(page: Page, route: string, button: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/_next\/static\/chunks\/[^/?]+\.js/, async (r) => {
    await held;
    await r.continue().catch(() => {}); // the page may be closing
  });
  await page.goto(route, { waitUntil: "commit" });
  const owned = await fingerTap(page, button);
  // The premise: React does not run this button yet, so the tap has no handler.
  expect(owned, "the scripts were not held back, so this run proves nothing").toBe(false);
  return release;
}

for (const { name, route, button, opens } of BUTTONS) {
  test(`${name}: a finger tap opens it on a ready page`, async ({ page }) => {
    await page.goto(route);
    const target = page.locator(`${button}:visible`).first();
    await expect
      .poll(() => target.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
      .toBe(true);
    await expect(page.locator(`${opens}:visible`)).toHaveCount(0);
    await fingerTap(page, button);
    await expect(page.locator(`${opens}:visible`).first()).toBeVisible({ timeout: 10_000 });
  });

  test(`${name}: a finger tap before the scripts arrive opens it when they do`, async ({ page }) => {
    const release = await tapBeforeScripts(page, route, button);
    await expect(page.locator(`${opens}:visible`)).toHaveCount(0);
    release();
    await expect(page.locator(`${opens}:visible`).first()).toBeVisible({ timeout: 15_000 });
  });
}

// A city of an earlier visit waits inside the window: an early tap opens it and
// filters by nothing (Sapir 28/12).
for (const [route, button] of [["/", "home-entry-location"], ["/producers", "header-discovery-location"]]) {
  test(`${route}: an early finger tap with a saved city opens the window that offers it`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("user_city", "חיפה"));
    const release = await tapBeforeScripts(page, route, `[data-testid="${button}"]`);
    release();
    await expect(page.getByRole("dialog").getByText("חיפה").first()).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).searchParams.get("city")).toBeNull();
  });
}

test("map near me: an early finger tap moves the map to the visitor", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 32.794, longitude: 34.9896 });
  // The list's first order changes every day. Farthest first, so the nearest one
  // always jumps to the top when the place is found: with the row that pushes the
  // map down in the same frame it was a layout shift of 0.905.
  const reads: Promise<void>[] = [];
  const farthestFirst = async (r: Route) => {
    const answer = await r.fetch();
    const rows: unknown = await answer.json();
    const far = (p: { lat?: number; lng?: number }) => Math.hypot((p.lat ?? 0) - 32.794, (p.lng ?? 0) - 34.9896);
    await r.fulfill({ response: answer, json: Array.isArray(rows) ? rows.sort((a, b) => far(b) - far(a)) : rows });
  };
  const sorted = (r: Route) => {
    const read = farthestFirst(r);
    reads.push(read);
    return read;
  };
  await page.route(/\/producers\?/, sorted);
  const release = await tapBeforeScripts(page, "/map", '[data-testid="map-near-me-pill"]');
  release();
  await expect(page.locator(".mehamakor-my-location")).toBeVisible({ timeout: 15_000 });
  // The pin shows before the list near it is read. A read still open when the test
  // ends fails it with «route.fetch: Test ended», so the last one is waited for.
  await page.unroute(/\/producers\?/, sorted);
  await Promise.all(reads);
});
