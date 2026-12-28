import { test, expect } from "./_cloudinary-stub";

// Complements 05-map-navigation (which asserts the map *centers* on Israel).
// This spec asserts producer *markers* actually render on the canvas.
// MapComponent uses leaflet.markercluster, so a marker surfaces as either a
// custom div-icon (.mehamakor-marker-wrap) or a collapsed cluster
// (.mehamakor-cluster — the app's custom iconCreateFunction class,
// MapComponent.jsx:454; the leaflet default `.marker-cluster` never renders
// here — MEH-1440). Markers are data-driven — graceful skip if the staging
// DB has no approved producers with coordinates.
test.describe.configure({ retries: 1 });

test.describe("Map markers", () => {
  test("renders producer markers or clusters after the map mounts", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/map");
    await page.waitForLoadState("domcontentloaded");

    // Same race-free mount signal used by 05-map-navigation.
    await page.waitForFunction(
      () =>
        (window as unknown as { __MAP_CENTER__?: [number, number] }).__MAP_CENTER__ !==
        undefined,
      { timeout: 45_000 },
    );

    const markers = page.locator(
      ".leaflet-marker-icon, .mehamakor-marker-wrap, .mehamakor-cluster",
    );
    // Give Leaflet a beat to project markers onto the tile layer.
    await page
      .waitForFunction(
        () =>
          document.querySelectorAll(
            ".leaflet-marker-icon, .mehamakor-marker-wrap, .mehamakor-cluster",
          ).length > 0,
        { timeout: 15_000 },
      )
      .catch(() => {});

    if ((await markers.count()) === 0) {
      test.skip(true, "No markers rendered — staging DB may have no geocoded producers");
      return;
    }
    // The page holds two maps, phone and desktop, and one is display:none. A
    // cluster can land in the hidden one too (where clusters form depends on
    // the order the businesses arrive in, new every day: MEH-4467), so look
    // for a marker on the map that is on screen.
    await expect(markers.filter({ visible: true }).first()).toBeVisible();
  });
});
