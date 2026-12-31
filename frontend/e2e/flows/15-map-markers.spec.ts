import { test, expect } from "./_cloudinary-stub";

// Complements 05-map-navigation (which asserts the map *centers* on Israel).
// This spec asserts producer *markers* actually render on the canvas.
// MapComponent uses leaflet.markercluster, so a marker surfaces as either a
// custom div-icon (.mehamakor-marker-wrap) or a collapsed cluster
// (.mehamakor-cluster — the app's custom iconCreateFunction class,
// MapComponent.jsx:454; the leaflet default `.marker-cluster` never renders
// here — MEH-1440). Every target is seeded with businesses that have
// coordinates, so a map with no marker is a broken map and fails: until MEH-4467
// it was skipped, and a map that drew nothing left the run green.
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
    // The page holds two maps, phone and desktop, and one is display:none. A
    // cluster can land in the hidden one too (where clusters form depends on
    // the order the businesses arrive in, new every day: MEH-4467), so look
    // for a marker on the map that is on screen.
    await expect(markers.filter({ visible: true }).first()).toBeVisible({ timeout: 15_000 });
  });
});
