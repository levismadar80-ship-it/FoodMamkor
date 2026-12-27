import { test, expect, type Page } from "../_cloudinary-stub";

/**
 * Spec:     manual/map-back-restore (MEH-2049 PR 1)
 * Purpose:  Back from a producer page, /map shows the same camera and the
 *           same selected business (card open). Phase 0 (staging, 08/11,
 *           Chromium + WebKit) measured the bug: picking a business from the
 *           list or a pin selects through a programmatic flyTo, which was
 *           never saved, so back landed on the default view with no card.
 * Locators: data-testid only (docs/E2E-LOCATORS.md). The selected card is the
 *           phone shell's (MobileSheetSelectedCard), so this runs on the
 *           mobile project only.
 * Reads:    sessionStorage["map_view_state"] (lib/map-view-state.js) right
 *           before leaving = the camera the visitor saw; window.__MAP_CENTER__
 *           after back = the camera the map opened on.
 */

const FIRST_PAINT = { timeout: 45_000 };

async function waitForMap(page: Page) {
  await page.waitForFunction(() => (window as unknown as { __MAP_CENTER__?: unknown }).__MAP_CENTER__ !== undefined, null, FIRST_PAINT);
}

async function savedCamera(page: Page) {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem("map_view_state") || "null"));
}

async function selectedName(page: Page) {
  return page.getByTestId("map-selected-card").locator("h3").first().textContent();
}

// The pick flies the map (focusProducer: 250 ms, then a 1.2 s flyTo) and the
// camera is saved only on the moveend at the END of the flight, so during the
// flight two reads agree although a write is still coming (MEH-3016: the
// "before" read mid-flight, lat off by 0.036). Read the camera only after it
// has stayed the same for longer than one whole flight.
const STABLE_MS = 2_000;
const STEP_MS = 250;

async function settledCamera(page: Page) {
  let prev = JSON.stringify(await savedCamera(page));
  let stableFor = 0;
  for (let waited = 0; waited < 20_000 && stableFor < STABLE_MS; waited += STEP_MS) {
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the stability loop: the camera must hold for STABLE_MS
    await page.waitForTimeout(STEP_MS);
    const now = JSON.stringify(await savedCamera(page));
    stableFor = now === prev ? stableFor + STEP_MS : 0;
    prev = now;
  }
  expect(stableFor, "map_view_state never settled").toBeGreaterThanOrEqual(STABLE_MS);
  return JSON.parse(prev);
}

// Resting, the sheet shows only the count: the list under it has next to no
// height, so a press on a card there hit the count row or the bottom bar when
// the page was a few pixels taller (26/12, twice in a row on the merge queue).
// As a person does: open the sheet, pick, and lower it to see the card.
async function pickFirstFromList(page: Page) {
  const handle = page.getByTestId("map-sheet-handle");
  const height = async () => (await page.getByTestId("map-bottom-sheet").boundingBox())?.height ?? 0;
  const card = page.getByTestId("map-sheet-content").getByTestId("map-card").first();
  await expect(card).toBeAttached(FIRST_PAINT);
  const resting = await height();
  await handle.click();
  await expect.poll(height, "the sheet opens").toBeGreaterThan(resting + 100);
  await card.click();
  await handle.click();
  await expect(page.getByTestId("map-selected-card")).toBeVisible();
}

async function leaveAndComeBack(page: Page) {
  const before = await settledCamera(page);
  const name = await selectedName(page);
  await page.getByTestId("map-selected-card").locator('a[href*="from=map"]').first().click();
  await page.waitForURL((u) => !u.pathname.endsWith("/map"), FIRST_PAINT);
  // MEH-3469: a client-side navigation keeps `window`, so the center the map
  // set before we left is still there after back, and waitForMap would pass
  // before the remounted map ran. Clear it so the read below is the new map's.
  await page.evaluate(() => {
    delete (window as unknown as { __MAP_CENTER__?: unknown }).__MAP_CENTER__;
  });
  await page.goBack();
  await waitForMap(page);
  const center = await page.evaluate(() => (window as unknown as { __MAP_CENTER__: [number, number] }).__MAP_CENTER__);
  return { before, name, center };
}

// MEH-3469: the config's `on-first-retry` trace records only the attempt that
// passed. Keep the trace of a failed attempt so the next first-attempt red can
// be read. File level: Playwright refuses `trace` inside a describe.
test.use({ trace: "retain-on-failure" });

test.describe("manual › /map back-navigation restores camera + selection (MEH-2049)", () => {
  test.beforeEach(async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "the selected card is the phone shell's");
    test.setTimeout(120_000);
    await page.addInitScript(() => localStorage.setItem("cookieConsent", "essential"));
  });

  test("a business picked from the list: same camera, same card after back", async ({ page }) => {
    await page.goto("/map");
    await waitForMap(page);
    await pickFirstFromList(page);
    // The selection is saved with the camera on screen (Phase 0: nothing was
    // saved before leaving, so back showed no card).
    await expect.poll(async () => (await savedCamera(page))?.selectedId ?? null).not.toBeNull();
    const { before, name, center } = await leaveAndComeBack(page);
    expect(center[0]).toBeCloseTo(before.lat, 2);
    expect(center[1]).toBeCloseTo(before.lng, 2);
    await expect(page.getByTestId("map-selected-card")).toBeVisible(FIRST_PAINT);
    expect(await selectedName(page)).toBe(name);
  });

  test("closing the card before leaving: back restores the camera with no card", async ({ page }) => {
    await page.goto("/map");
    await waitForMap(page);
    await pickFirstFromList(page);
    await page.getByTestId("map-mobile-shell").getByTestId("map-selected-card-close").click();
    await expect(page.getByTestId("map-selected-card")).toHaveCount(0);
    await expect.poll(async () => (await savedCamera(page))?.selectedId ?? null).toBeNull();
    const before = await settledCamera(page);
    await page.goto("/about");
    await page.goBack();
    await waitForMap(page);
    const center = await page.evaluate(() => (window as unknown as { __MAP_CENTER__: [number, number] }).__MAP_CENTER__);
    expect(center[0]).toBeCloseTo(before.lat, 2);
    // eslint-disable-next-line playwright/no-wait-for-timeout -- a card must NOT appear late; toHaveCount(0) alone passes at once
    await page.waitForTimeout(1500);
    await expect(page.getByTestId("map-selected-card")).toHaveCount(0);
  });

  test("a fresh visit is the default view with no card", async ({ page }) => {
    await page.goto("/map");
    await waitForMap(page);
    const center = await page.evaluate(() => (window as unknown as { __MAP_CENTER__: [number, number] }).__MAP_CENTER__);
    expect(center).toEqual([32.28, 35.02]);
    await expect(page.getByTestId("map-selected-card")).toHaveCount(0);
  });
});
