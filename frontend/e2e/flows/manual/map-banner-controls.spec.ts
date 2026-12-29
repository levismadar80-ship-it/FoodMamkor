import type { Locator } from "@playwright/test";
import { test, expect, type Page } from "../_cloudinary-stub";
import { OWN_TILE, TILE_PNG } from "./_map-shared";

/**
 * Spec:  manual/map-banner-controls (MEH-2517)
 *
 * The mobile map's control column (the marker key) rides the bottom
 * sheet's top edge. While the cookie banner shows, MapClient lifts the pane's
 * bottom off the viewport's by the banner's footprint (MEH-945). Before this
 * card the ride was measured from the pane's bottom anyway, so the strip was
 * counted twice. On a short phone the column climbed over the Leaflet zoom
 * buttons and up onto the «סינון» row. Measured at 375x667: the key circle was
 * at y=240, and axe target-size failed on both zoom buttons.
 *
 * A first-visit user is exactly the case with the banner up, so both states
 * are pinned:
 *   banner up   - zoom buttons are hit-testable and the column clears them,
 *                 stays inside the map canvas, and stays above the banner. So does
 *                 the near-me button, which stood partly behind it until 29/12.
 *   banner gone - the ride is unchanged: the key sits 68px above the sheet's
 *                 edge (it took the pickup-layer toggle's slot when that toggle
 *                 was removed, 13/11).
 */

const VIEWPORTS = [
  { width: 375, height: 667 },
  { width: 393, height: 727 },
  { width: 375, height: 812 },
];

type Box = { x: number; y: number; width: number; height: number };
const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function box(l: Locator): Promise<Box> {
  const b = await l.boundingBox();
  if (!b) throw new Error("no bounding box: element is not rendered");
  return b;
}

async function openMap(page: Page, consented: boolean) {
  if (consented) {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("cookieConsent", "essential"); // CookieBanner.jsx:30
      } catch {
        /* private mode */
      }
    });
  }
  await page.route(OWN_TILE, (r) => r.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG }));
  await page.goto("/map");
  const shell = page.getByTestId("map-mobile-shell");
  const zoomIn = shell.locator(".leaflet-control-zoom-in");
  const zoomOut = shell.locator(".leaflet-control-zoom-out");
  const key = shell.getByTestId("map-key-toggle-mobile");
  const nearMe = shell.getByTestId("map-near-me-pill");
  const canvas = shell.locator(".leaflet-container");
  for (const l of [zoomIn, zoomOut, key]) await expect(l).toBeVisible({ timeout: 45_000 });
  if (consented) await expect(page.getByTestId("cookie-banner")).toHaveCount(0);
  else await expect(page.getByTestId("cookie-banner")).toBeVisible();
  // The column animates `bottom` (--map-sheet-anim, 300ms): settle on a stable
  // position instead of a fixed wait.
  let last = "";
  await expect
    .poll(async () => {
      const now = JSON.stringify(await box(key));
      const same = now === last;
      last = now;
      return same;
    }, { intervals: [150, 150, 250, 400] })
    .toBe(true);
  return { zoomIn, zoomOut, key, nearMe, canvas };
}

/**
 * True when a tap at the element's centre, and at the quarter points of its
 * diagonal, lands on it. Quarter points rather than corners: the column's
 * controls are circles, and a box corner is outside the circle.
 */
async function hitTestable(l: Locator): Promise<boolean> {
  return l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const pts = [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + r.width / 4, r.top + r.height / 4],
      [r.right - r.width / 4, r.bottom - r.height / 4],
    ];
    return pts.every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
  });
}

test.describe("manual › /map control column with the cookie banner up (MEH-2517)", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name === "desktop", "the sheet-edge column is the mobile shell's");
  });

  for (const vp of VIEWPORTS) {
    test(`${vp.width}x${vp.height} banner up: the column clears the zoom buttons and stays on the canvas`, async ({ page }) => {
      await page.setViewportSize(vp);
      const { zoomIn, zoomOut, key, nearMe, canvas } = await openMap(page, false);
      expect(await hitTestable(zoomIn), "zoom-in is covered").toBe(true);
      expect(await hitTestable(zoomOut), "zoom-out is covered").toBe(true);
      const zoomBar = await box(zoomIn.locator(".."));
      const c = await box(canvas);
      const banner = await box(page.getByTestId("cookie-banner"));
      for (const [name, l] of [["key", key], ["near-me", nearMe]] as const) {
        const b = await box(l);
        expect(overlaps(b, zoomBar), `${name} toggle overlaps the zoom bar`).toBe(false);
        expect(b.y, `${name} toggle climbed above the map canvas`).toBeGreaterThanOrEqual(c.y);
        expect(b.y + b.height, `${name} toggle sits under the cookie banner`).toBeLessThanOrEqual(banner.y);
        expect(await hitTestable(l), `${name} toggle is covered`).toBe(true);
      }
      expect(overlaps(await box(key), await box(nearMe)), "the two buttons overlap").toBe(false);
    });

    test(`${vp.width}x${vp.height} banner gone: the column still rides the sheet edge`, async ({ page }) => {
      await page.setViewportSize(vp);
      const { key, nearMe } = await openMap(page, true);
      const sheet = await box(page.getByTestId("map-bottom-sheet"));
      const k = await box(key);
      const n = await box(nearMe);
      expect(Math.abs(sheet.y - (n.y + n.height) - 12), "near-me is not 12px above the sheet edge").toBeLessThanOrEqual(1);
      expect(Math.abs(sheet.y - (k.y + k.height) - 68), "key is not 68px above the sheet edge").toBeLessThanOrEqual(1);
    });
  }
});

// MEH-2524: the canvas's own `min-h-[500px]` used to come back once the banner
// was dismissed, so on a phone shorter than ~750px the canvas ran past the
// viewport (82px at 375x667). The OSM attribution rides the sheet edge measured
// from the canvas bottom, so it ended up under the sheet and the nav pill. It is
// an ODbL licence requirement, not decoration.
test.describe("manual › /map canvas fits the viewport and the OSM attribution shows (MEH-2524)", () => {
  test.beforeEach(({}, info) => {
    test.skip(info.project.name === "desktop", "the sheet and the 500px floor are the mobile shell's");
  });

  for (const vp of VIEWPORTS) {
    for (const consented of [true, false]) {
      test(`${vp.width}x${vp.height} banner ${consented ? "gone" : "up"}: canvas inside the viewport, attribution above the sheet`, async ({ page }) => {
        await page.setViewportSize(vp);
        const { canvas } = await openMap(page, consented);
        const attribution = page.getByTestId("map-mobile-shell").locator(".leaflet-control-attribution");
        await expect(attribution).toBeVisible();
        const c = await box(canvas);
        expect(c.y + c.height, "the map canvas runs past the bottom of the viewport").toBeLessThanOrEqual(vp.height + 0.5);
        const sheet = await box(page.getByTestId("map-bottom-sheet"));
        const a = await box(attribution);
        expect(a.y + a.height, "the attribution sits under the sheet's top edge").toBeLessThanOrEqual(sheet.y);
        expect(await hitTestable(attribution), "the attribution is covered").toBe(true);
      });
    }
  }
});

// MEH-3820: on a slow phone the map used to move ~6 s into the load (0.118
// CLS): its top padding was a guessed bar height corrected after mount, and the
// banner's strip was reserved only after hydration. The server HTML now lays the
// map out exactly where the hydrated page keeps it. The "before" box is read
// with every JS chunk refused, so it is the server HTML plus the inline scripts
// only (the CSS still loads), which is what a slow phone shows first.
test.describe("manual › /map does not move when the page hydrates (MEH-3820)", () => {
  test.beforeEach(({}, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the Playwright project, which the product cannot move: the reserve exists only in the phone shell
    test.skip(info.project.name === "desktop", "the banner reserve and the in-flow bar are the mobile shell's");
  });

  const mapBox = (page: Page) =>
    page.locator("[data-map-banner-reserve]").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { top: Math.round(r.top), height: Math.round(r.height), padBottom: Math.round(parseFloat(getComputedStyle(el).paddingBottom)) };
    });

  for (const vp of [VIEWPORTS[0], VIEWPORTS[2]]) {
    test(`${vp.width}x${vp.height} banner up: the map's box is the same before and after hydration`, async ({ page, browser }) => {
      const cold = await browser.newPage({ viewport: vp });
      await cold.route(/\/_next\/static\/chunks\/.*\.js(\?|$)/, (r) => r.abort());
      await cold.route(OWN_TILE, (r) => r.fulfill({ status: 200, contentType: "image/png", body: TILE_PNG }));
      await cold.goto("/map");
      await expect(cold.getByTestId("cookie-banner")).toBeVisible();
      // The banner sits outside the route's Suspense boundary, so it can be up
      // while the map is still streaming: on a slow first response the route
      // loader is on screen and the map waits in React's hidden `S:0`
      // container (measured on a cold local server: box 0,0, `hidden`
      // ancestor S:0, 1 of 3 runs; staging push run 45515738073 read the same
      // 0 at 375x812). Read the box only once the map's own bar is in place.
      await expect(cold.getByTestId("map-mobile-bar")).toBeVisible({ timeout: 20_000 });
      const before = await mapBox(cold);
      const bannerH = Math.round((await box(cold.getByTestId("cookie-banner"))).height);
      await cold.close();
      expect(before.padBottom, "the server HTML does not reserve the banner's strip").toBeGreaterThanOrEqual(bannerH);

      await page.setViewportSize(vp);
      await openMap(page, false);
      const after = await mapBox(page);
      expect(Math.abs(after.top - before.top), `map top moved on hydration (${before.top} -> ${after.top})`).toBeLessThanOrEqual(1);
      expect(Math.abs(after.height - before.height), `map height changed on hydration (${before.height} -> ${after.height})`).toBeLessThanOrEqual(1);
      expect(Math.abs(after.padBottom - before.padBottom), "the banner reserve changed on hydration").toBeLessThanOrEqual(1);
    });
  }

  test("banner up but hidden under the open sheet: no strip is reserved", async ({ page }) => {
    await page.setViewportSize(VIEWPORTS[0]);
    await openMap(page, false);
    expect((await mapBox(page)).padBottom).toBeGreaterThan(0);
    // useMapFilters.js sets this class while a business is picked, and
    // globals.css hides the banner under it. Set directly: the subject is the
    // reserve's reaction to the hidden banner, not how a business is picked.
    await page.evaluate(() => document.body.classList.add("sheet-open"));
    await expect(page.getByTestId("cookie-banner")).toBeHidden();
    await expect.poll(async () => (await mapBox(page)).padBottom).toBe(0);
  });
});

// MEH-4622 (Sapir 11/12, IMG_1380): the near-me circle and «מה רואים במפה?»
// share the map-controls layer, and the circle comes later in the DOM, so it
// sat on top of the open panel's rows. It now steps aside while the panel is
// open and comes back when the panel closes.
test.describe("manual › /map near-me steps aside for the open marker key (MEH-4622)", () => {
  test.beforeEach(({}, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the Playwright project: NearMePill is the phone shell's
    test.skip(info.project.name === "desktop", "NearMePill is the mobile shell's");
  });

  test("390x844: open key hides near-me, every row takes its own tap; closed key brings it back", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { key } = await openMap(page, true);
    const shell = page.getByTestId("map-mobile-shell");
    const nearMe = shell.getByTestId("map-near-me-pill");
    await expect(nearMe).toBeVisible();
    await key.click();
    const panel = shell.getByTestId("map-key-panel");
    await expect(panel).toBeVisible();
    await expect(nearMe).toBeHidden();
    for (const row of await panel.getByTestId("map-key-row").all()) {
      expect(await hitTestable(row), "a key row is covered").toBe(true);
    }
    await key.click();
    await expect(panel).toHaveCount(0);
    await expect(nearMe).toBeVisible();
  });
});
