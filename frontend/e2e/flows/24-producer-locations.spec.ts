import { test, expect } from "./_cloudinary-stub";
import { stableCatalog } from "./_stable-catalog";
import { readList } from "./_list-read";

/**
 * MEH-1432 (MEH-1388 chunk 6 — closes the producer_locations epic): end-to-end
 * coverage for the multi-location surface shipped across chunks 1-4a
 * (schema -> MIN-Haversine geo -> per-location map markers + unique-business
 * cluster -> owner CRUD).
 *
 * NO MOCKS (e2e/CLAUDE.md, MEH-417): these run against the real Railway staging
 * backend the CI `next start` proxies to. The assertions RUN unconditionally
 * (no skip guards) — they require the multi-location demo data seeded by
 * `backend/scripts/seed_demo_business.py --refresh` (a 10-location producer in
 * one city + a delivery-only producer with a pickup). Until staging carries that
 * seed the seed-dependent tests fail loudly (that is the point — chunk 5 was
 * green-by-skip); the E2E gate is non-required so this does not block merge, and
 * they go green on the first E2E run after the staging re-seed.
 */

const MAP_MOUNT = () =>
  (window as unknown as { __MAP_CENTER__?: [number, number] }).__MAP_CENTER__ !==
  undefined;

type Loc = {
  kind?: string;
  lat?: number | null;
  lng?: number | null;
  is_primary?: boolean;
};
type Producer = { id: string | number; name?: string; locations?: Loc[] };

async function fetchProducers(page: import("@playwright/test").Page): Promise<Producer[]> {
  const res = await readList(page.request, "/api/producers");
  expect(res.ok(), "GET /producers must respond 2xx").toBeTruthy();
  const body = await res.json();
  expect(Array.isArray(body), "GET /producers must return an array").toBe(true);
  // MEH-3845: never another run's temporary business (_stable-catalog.ts).
  return stableCatalog(body as Producer[]);
}

const usableCoords = (l: Loc) =>
  typeof l?.lat === "number" &&
  typeof l?.lng === "number" &&
  !Number.isNaN(l.lat) &&
  !Number.isNaN(l.lng);

// The subject is the multi-location business with the MOST usable pins, not the
// first one in listing order. Listing order is ranking, and it moves: on 13/11
// a 3-pin demo business outranked the 10-pin seeded one on staging, the specs
// below followed it, and the mobile reveal loop ended inside a neighbouring
// cluster with no secondary pin in view (staging runs 43427042667 and
// 43427151597, failed on retry too). Most pins is a property of the seed, so
// the choice no longer depends on who ranks first that day.
const multiLoc = (producers: Producer[]) =>
  producers
    .map((p) => ({ p, n: (p.locations || []).filter(usableCoords).length }))
    .filter(({ n }) => n >= 2)
    .sort((a, b) => b.n - a.n)[0]?.p;

// MEH-1451: recenter the map onto the seeded multi-location producer via the
// app's OWN near-me flow — mock geolocation at one of its pins, then click the
// near-me control so goToMyLocation flies there (MapComponent.jsx:355). Shared
// by :96 (asserts the per-location secondary markers at that zoom) and :66
// (which then zooms out to a clustering level). markercluster only materialises
// in-view markers, so both tests must bring the seeded pins into view first.
// Returns the seeded producer. Do NOT touch app code — this is spec-side setup.
async function recenterOnSeededProducer(
  page: import("@playwright/test").Page,
  context: import("@playwright/test").BrowserContext,
  producers: Producer[],
): Promise<Producer> {
  const multi = multiLoc(producers);
  expect(
    multi,
    "a multi-location producer must be seeded (seed_demo_business.py --refresh)",
  ).toBeTruthy();

  const coords = (multi!.locations || []).filter(usableCoords);
  const secondaryLoc =
    coords.find((l) => l.kind === "pickup" || l.kind === "market_stand") || coords[0];
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({
    latitude: secondaryLoc.lat!,
    longitude: secondaryLoc.lng!,
  });

  // MEH-3054: one pin per business — pickup / market_stand pins are drawn only
  // for the selected business, or for all while «איסוף עצמי» is on. These
  // tests are about those pins, so they open /map with the chip on.
  await page.goto("/map?pickup_points=1");
  await page.waitForLoadState("domcontentloaded");
  await page.waitForFunction(MAP_MOUNT, { timeout: 45_000 });

  // LocationModal can mask the map controls when no userCity is saved —
  // dismiss it if present (07-gps-button precedent, MEH-262/263).
  const skipBtn = page.getByRole("button", { name: "דלגו לעכשיו" });
  try {
    await skipBtn.waitFor({ state: "visible", timeout: 2500 });
    await skipBtn.click();
    await skipBtn.waitFor({ state: "hidden", timeout: 2000 });
  } catch {
    // modal did not appear — proceed
  }

  // Per-project near-me control: desktop GPS circle (MapPane, hidden lg:flex)
  // or the mobile NearMePill — handleGpsClick and goToMyLocation, both a zoom-13 flyTo.
  // :visible scopes to the active shell (MapClient renders twice — 07 precedent).
  const nearMe = page
    .locator(
      '[aria-label="מרכזו את המפה על המיקום שלי"]:visible, [aria-label="הצגת בתי עסק קרובים למיקום שלי"]:visible',
    )
    .first();
  await expect(nearMe).toBeVisible({ timeout: 15_000 });
  // MEH-4538: tap near-me only once the map's own /producers read has drawn
  // its pins. A tap before that runs the empty-near-me guard
  // (MapClient.jsx handleGoToMyLocation) over an empty list, which shows
  // «אין עדיין בתי עסק לידך» and flies the camera back to the zoom-8 default
  // instead of onto the seeded pin (measured locally with /api/producers held
  // 4 s: the notice on 6/6 runs).
  await waitForPinsInView(page);
  // MEH-4538: both near-me paths (goToMyLocation on mobile, handleGpsClick on
  // desktop) write the fix to localStorage `user_location`
  // (lib/user-location.js STORAGE_KEY) in the same callback that starts the
  // flight. The context is fresh, so the key is cleared first and its
  // appearance means "the flight has begun".
  await page.evaluate(() => window.localStorage.removeItem("user_location"));
  await nearMe.click();
  await page.waitForFunction(() => window.localStorage.getItem("user_location") !== null, null, {
    timeout: 15_000,
  });
  await waitForCameraLanded(page);
  return multi!;
}

// MEH-2323: markercluster tears down and rebuilds its cluster icons on every
// zoom, and Leaflet animates the zoom itself. While either runs, the map pane
// carries `leaflet-cluster-anim` (leaflet.markercluster-src.js:1240, removed in
// _animationEnd) or `leaflet-zoom-anim` (leaflet-src.js:4808/4834). Reading the
// cluster DOM inside that window is what flaked: `count()` saw N clusters, the
// rebuild removed one, and the per-index read that followed
// (`.nth(3).innerText()` / `.boundingBox()`) auto-waited 20 s for an element
// that no longer existed. Wait on the libraries' own "animating" markers — a
// condition, not a timer — before any read of the cluster set.
const MAP_SETTLED = () => !document.querySelector(".leaflet-cluster-anim, .leaflet-zoom-anim");
async function waitForMapSettled(page: import("@playwright/test").Page) {
  await page.waitForFunction(MAP_SETTLED, null, { timeout: 15_000 });
}

// MEH-4538: flyTo (1.2 s, the near-me flight) sets neither class MAP_SETTLED
// reads, so a gate that only waits for pins passed on the clusters of the
// view the camera was leaving, and the reveal loop clicked a cluster
// mid-flight. That click starts markercluster's zoom-to-bounds, which stops
// the flight wherever it was: the camera ends away from the seed, the loop
// finds no cluster in view and breaks, and the assertion waits 20 s for pins
// that are off screen (PR #6213 run 48515083370 and PR #6234 run
// 48514994463, the same 30 s red; reproduced locally at 3x CPU throttle,
// red 1/6). Every frame of a flight moves the tile levels and the marker
// icons, so the camera has landed when their positions in the visible map
// stay the same for `frames` consecutive animation frames (counted, not a
// timer — testing.md MEH-2972) and no zoom animation is running.
async function waitForCameraLanded(page: import("@playwright/test").Page, frames = 10) {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve, reject) => {
        const map = [...document.querySelectorAll(".leaflet-container")].find((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        if (!map) return reject(new Error("no visible map"));
        let last = "";
        let same = 0;
        // A timer, not a check inside tick: rAF stops on a hidden page (same
        // reason as _layout-settled.ts).
        const timer = setTimeout(
          () => reject(new Error(`camera still moving after 15 s (last ${last.slice(0, 200)})`)),
          15_000,
        );
        const tick = () => {
          const parts = [
            ...map.querySelectorAll(".leaflet-tile-container, .leaflet-marker-icon, path.leaflet-interactive"),
          ].map((el) => {
            const r = el.getBoundingClientRect();
            return `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`;
          });
          const animating = !!map.querySelector(".leaflet-cluster-anim, .leaflet-zoom-anim");
          const sig = `${animating}|${parts.join(";")}`;
          same = sig === last && !animating ? same + 1 : 0;
          last = sig;
          if (same >= n) {
            clearTimeout(timer);
            return resolve();
          }
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    frames,
  );
}

// The map draws its pins only when its /producers read answers. Wait until a
// cluster or a secondary pin sits inside the visible map box (MapClient renders
// twice; the hidden shell's boxes are zero or off-screen, as in
// clickCentremostCluster below).
async function waitForPinsInView(page: import("@playwright/test").Page) {
  await page.waitForFunction(
    () => {
      const map = [...document.querySelectorAll(".leaflet-container")].find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!map) return false;
      const box = map.getBoundingClientRect();
      return [...document.querySelectorAll(".mehamakor-cluster, .mehamakor-marker-secondary")].some((el) => {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) return false;
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
      });
    },
    null,
    { timeout: 30_000 },
  ).catch((e) => {
    throw new Error(`no cluster or secondary pin was drawn inside the visible map within 30 s (the map's /producers read, or the near-me flight): ${e}`);
  });
}

// MEH-1568: click the cluster CLOSEST TO THE MAP CENTRE, not `.first()` in DOM
// order. near-me flies the camera onto one of the seeded producer's own pins, so
// the centremost cluster is the seeded one — this is the deterministic form
// MEH-1440 asked for (blind `.first()` could pick a cluster in another region
// and strand the zoom away from the seed). Returns false only when there is no
// cluster to click; a click that misses a cluster rebuilt under it returns
// true so the caller's bounded loop tries again. Spec-side only — do NOT touch
// app code.
async function clickCentremostCluster(
  page: import("@playwright/test").Page,
): Promise<boolean> {
  await waitForMapSettled(page);
  const clusters = page.locator(".mehamakor-cluster");
  const mapBox = await page.locator(".leaflet-container:visible").first().boundingBox();
  if (!mapBox) return false;
  const centre = { x: mapBox.x + mapBox.width / 2, y: mapBox.y + mapBox.height / 2 };

  // MEH-2323: one atomic DOM snapshot instead of count() + nth(i).boundingBox()
  // per index — the per-index form is the race described at MAP_SETTLED.
  // Zero-size boxes are the hidden shell (MapClient renders twice).
  // MEH-2323 (04/11 staging probe): only clusters whose centre lies INSIDE the
  // visible map box are candidates — the other shell's clusters can have a
  // non-zero box off-screen (measured at y=1216 under a 257–507 map). And the
  // click is a plain pointer click at that centre: `locator.click()` retried
  // ×6 on an intercepted pointer in the 03/11 trace, and its scroll-into-view
  // can move the page under the map. The same probe zoomed 13→15→16 and left
  // 5 secondary pins individual with this form.
  const best = await clusters.evaluateAll(
    (els, { c, box }) => {
      let hit: { x: number; y: number } | null = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        if (x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height) continue;
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < bestDistance) {
          bestDistance = d;
          hit = { x, y };
        }
      }
      return hit;
    },
    { c: centre, box: mapBox },
  );
  if (!best) return false;
  await page.mouse.click(best.x, best.y);
  return true;
}

test.describe("producer_locations — multi-location E2E (MEH-1388)", () => {
  test.describe.configure({ retries: 1 });

  // (1) Serialization contract (chunks 1-2): every producer in the public feed
  // carries a `locations[]` array.
  test("the /producers feed serializes a locations[] array on every producer", async ({ page }) => {
    test.setTimeout(60_000);
    const producers = await fetchProducers(page);
    expect(producers.length, "staging feed must have producers").toBeGreaterThan(0);
    for (const p of producers) {
      expect(Array.isArray(p.locations), `producer ${p.id} must expose locations[]`).toBe(true);
    }
  });

  // (2) Cluster badge counts UNIQUE BUSINESSES, not markers (chunk 3). The
  // non-negotiable invariant, asserted at E2E level: a cluster's badge can never
  // exceed the number of producers in the feed — a marker-counting badge would,
  // once any business owns >1 pin (the 10-location demo producer clusters as 1).
  test("cluster badges never exceed the unique-producer count", async ({ page, context }) => {
    test.setTimeout(120_000);
    const producers = await fetchProducers(page);
    // MEH-1451: :66 previously counted `.mehamakor-cluster` at the FIXED initial
    // viewport (center [32.28,35.02] zoom 8, MapComponent.jsx:411), where the
    // seeded זכרון יעקב pins aren't guaranteed materialised → clusterCount=0.
    // Bring them into view with the SAME near-me flow :96 uses, then zoom out so
    // the co-located per-location pins collapse into one cluster.
    // MEH-1568: the zoom-out is no longer about crossing a clustering threshold
    // — disableClusteringAtZoom is GONE, so clustering is live at every zoom.
    // It now just widens the view until pins are close enough (in pixels) to
    // group under the zoom-scaled maxClusterRadius (MapComponent.jsx — 60px
    // below zoom 11, 40px from 11 in). The loop is unchanged and still exits on
    // the first cluster.
    // REUSES: recenterOnSeededProducer (this file) — same viewport setup as :96.
    await recenterOnSeededProducer(page, context, producers);

    // Confirm the recenter landed before zooming out. MEH-1568: with clustering
    // now live at zoom 13, the seeded pins may materialise EITHER as individual
    // secondary markers OR already collapsed into a cluster — accept either as
    // the "camera arrived" signal, so this no longer depends on the dead zone.
    await expect
      .poll(
        async () =>
          (await page.locator(".mehamakor-marker-secondary").count()) +
          (await page.locator(".mehamakor-cluster").count()),
        {
          message: "recenter must bring the seeded per-location pins into view",
          timeout: 20_000,
        },
      )
      .toBeGreaterThan(0);

    // Zoom out from near-me's zoom 13 using the app's own Leaflet zoom-out
    // control (zoomControl:true, MapComponent.jsx:401). Click until a cluster
    // materialises — condition-based + bounded (robust to a dropped click), NOT
    // a fixed waitForTimeout. :visible scopes to the active shell (MapClient
    // renders twice — 07 precedent).
    const zoomOut = page.locator(".leaflet-control-zoom-out:visible").first();
    const clusters = page.locator(".mehamakor-cluster");
    for (let i = 0; i < 6 && (await clusters.count()) === 0; i++) {
      await zoomOut.click();
      await clusters.first().waitFor({ state: "visible", timeout: 2500 }).catch(() => {});
    }
    await expect(
      clusters.first(),
      "the seeded multi-location producer must render a cluster at a clustering zoom",
    ).toBeVisible({ timeout: 15_000 });

    // The non-negotiable invariant (unchanged): a unique-business cluster badge
    // can never exceed the number of producers in the feed.
    // MEH-1568: scoped to MULTI-business clusters. A single-business cluster now
    // renders that business's category marker + its POINT count
    // (.mehamakor-cluster-single) — a legitimately marker-scale number that can
    // exceed the producer count (the 10-location demo producer alone reads 10),
    // so folding it into this assertion would assert the wrong invariant.
    const multiBusinessClusters = page.locator(
      ".mehamakor-cluster:not(.mehamakor-cluster-single)",
    );
    // MEH-2323: read the badges only once the zoom-out has finished animating,
    // and as one snapshot (allInnerTexts does not auto-wait per index) — see
    // MAP_SETTLED for the race this replaces.
    await waitForMapSettled(page);
    const clusterCount = await clusters.count();
    expect(clusterCount, "at least one cluster must be present after zoom-out").toBeGreaterThan(0);
    const producerCount = producers.length;
    for (const text of await multiBusinessClusters.allInnerTexts()) {
      const badge = parseInt(text.trim(), 10);
      if (Number.isNaN(badge)) continue;
      expect(badge, "a unique-business cluster badge cannot exceed the producer count").toBeLessThanOrEqual(
        producerCount,
      );
      expect(badge).toBeGreaterThan(0);
    }

    // MEH-1568: and the single-business cluster must read as a real point count,
    // never the old "1" (which looked like a broken badge).
    const singleClusters = page.locator(".mehamakor-cluster-single");
    for (const text of await singleClusters.allInnerTexts()) {
      const badge = parseInt(text.trim(), 10);
      if (Number.isNaN(badge)) continue;
      expect(
        badge,
        "a single-business cluster shows how many POINTS it holds (>= 2), not '1'",
      ).toBeGreaterThan(1);
    }
  });

  // (3) A multi-location producer fans out into per-location markers, and a
  // secondary (pickup / market_stand) marker opens the SAME business card
  // (chunk 3). MEH-1440: blind cluster-clicking (`.first()` + zoomToBounds x5)
  // was non-deterministic — the first cluster in DOM can belong to a different
  // region, and zooming into it strands the loop away from the seeded pins
  // (markercluster only materialises in-view markers), so the secondary
  // markers never appeared on CI. Deterministic form: mock geolocation at one
  // of the producer's secondary pins and ride the app's own near-me flow.
  //
  // MEH-1568: this test used to rely on the DEAD ZONE for its reveal —
  // near-me's zoom 13 sat past disableClusteringAtZoom:11, so clustering was
  // simply off and every pin rendered individually. That is exactly the bug
  // (pins at identical coordinates stacked unclickably), so the option is gone
  // and the reveal is now the real user path: click the cluster covering the
  // camera until the individual pins are reachable. markercluster zooms into
  // the cluster's bounds, and when a cluster CANNOT be split by zooming — the
  // identical-coordinates case — it spiderfies at max zoom into a clickable
  // ring (leaflet.markercluster-src.js:868-888). Either way the loop only
  // terminates when every seeded point is individually reachable, which is the
  // property this ticket restores.
  test("a multi-location producer's markers all open the same business card", async ({ page, context }) => {
    test.setTimeout(120_000);
    const producers = await fetchProducers(page);
    // MEH-1451: the geolocation + near-me viewport setup moved into the shared
    // recenterOnSeededProducer helper (now also used by :66).
    await recenterOnSeededProducer(page, context, producers);

    const secondary = page.locator(".mehamakor-marker-secondary");
    // Staging run 48362357901 (09/12, mobile, both attempts): the loop below
    // ran before the map had drawn any pin. Staging answered /producers in
    // 1-3 s that hour, so the first pass found no cluster in view, took that
    // as "nothing left to split" and broke out, and the pins that arrived a
    // moment later were never clicked. Reproduced locally by holding
    // /api/producers for 3 s: red 3/3, a "4" cluster and the business's pin
    // on screen in the failure screenshot. Gate on the pins being drawn in
    // the visible map first; the loop's "no cluster" exit then means what it
    // says.
    await waitForPinsInView(page);
    // Reveal loop: while the seeded points are still collapsed into a cluster,
    // click the centremost cluster (zoom-in, then spiderfy at max zoom). Bounded
    // + condition-based, never a fixed wait. Exits immediately when the pins are
    // already individual at this zoom.
    // MEH-2323 (03/11 trace): the count is read only AFTER the zoom/cluster
    // animation settles. Mid-animation, markercluster shows a child pin for a
    // few hundred ms and then re-collapses it into the cluster at the new zoom.
    // The old loop exited on that transient pin (count 1 at t+0.03s, 0 again
    // after settle), so the click loop below ran over zero markers.
    for (let i = 0; i < 6; i++) {
      await waitForMapSettled(page);
      if ((await secondary.count()) > 0) break;
      const clicked = await clickCentremostCluster(page);
      if (!clicked) break;
      await secondary
        .first()
        .waitFor({ state: "visible", timeout: 4_000 })
        .catch(() => {});
    }
    await waitForMapSettled(page);

    await expect(
      secondary.first(),
      "pickup/market_stand markers must be individually reachable — by zoom or by spiderfy",
    ).toBeVisible({ timeout: 20_000 });

    // MEH-1440 run 29899891331: at zoom 13 the seeded pins can overlap, so a
    // neighbouring marker's DOM may intercept the pointer over `.first()`
    // ("subtree intercepts pointer events"). Click the first secondary marker
    // that ACCEPTS the click instead of pinning the assertion to index 0.
    // MEH-2323: the reveal's last zoom / spiderfy may still be animating, and a
    // marker clicked mid-animation is detached under the pointer — settle first.
    await waitForMapSettled(page);
    const secondaryCount = await secondary.count();
    let clicked = false;
    for (let i = 0; i < secondaryCount && !clicked; i++) {
      clicked = await secondary
        .nth(i)
        .click({ timeout: 3_000 })
        .then(() => true)
        .catch(() => false);
    }
    expect(clicked, "at least one secondary marker must accept a click").toBe(true);
    // The shared compact MapProducerCard (data-testid="map-card") renders in the
    // selected slot / bottom sheet for the clicked location's business.
    // MEH-1440 run 29900524694: MapClient renders BOTH shells (desktop lg:grid
    // + mobile lg:hidden), so a bare .first() can resolve to the card in the
    // display:none shell — scope to :visible (07-gps-button precedent).
    await expect(page.locator('[data-testid="map-card"]:visible').first()).toBeVisible({
      timeout: 15_000,
    });
  });

  // (4) Nearest-point geo search (chunk 2 MIN-Haversine): a distance-ordered
  // query from a point near a NON-primary pin returns that business with a
  // distance == its NEAREST location (not its primary). Asserted at the API level
  // — deterministic, and free of the map-center signal, which is a hardcoded
  // mount flag (MapComponent.jsx:415), not the live center.
  test("near-me distance reflects the nearest location, not the primary", async ({ page }) => {
    test.setTimeout(60_000);
    const producers = await fetchProducers(page);
    const multi = multiLoc(producers);
    expect(multi, "a multi-location producer must be seeded").toBeTruthy();

    const coords = (multi!.locations || []).filter(usableCoords);
    const target = coords.find((l) => !l.is_primary) || coords[0];
    // MEH-3219 (B17): the server rounds lat/lng to 2 decimals (~1 km), so query
    // from the pin's own rounded point — an offset on top of the rounding could
    // land just over 1 km. Worst case here is ~0.73 km.
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const res = await page.request.get(
      `/api/producers?lat=${r2(target.lat!)}&lng=${r2(target.lng!)}&radius_km=5`,
    );
    expect(res.ok(), "geo search must respond 2xx").toBeTruthy();
    const near = (await res.json()) as Array<Producer & { distance_km?: number }>;
    const hit = near.find((p) => String(p.id) === String(multi!.id));
    expect(hit, "the multi-location business must be within radius of its nearest pin").toBeTruthy();
    if (typeof hit?.distance_km === "number") {
      // At most ~0.73km to the nearest pin (rounding) — under 1km, proving MIN-distance
      // (its primary is farther away).
      expect(hit.distance_km, "distance should equal the NEAREST location (≤ ~0.73km after rounding)").toBeLessThan(1);
    }
  });

  // (5) MEH-213 reversal (chunk 2): a delivery-only producer with a pickup
  // location reappears in the feed (== visible on /map). Its signature: it has
  // usable location(s), all of kind pickup / market_stand (no branch).
  test("a delivery-only producer with a pickup location is visible in the feed", async ({ page }) => {
    test.setTimeout(60_000);
    const producers = await fetchProducers(page);
    const deliveryOnlyWithPickup = producers.find((p) => {
      const locs = (p.locations || []).filter(usableCoords);
      return (
        locs.length > 0 &&
        locs.every((l) => l.kind === "pickup" || l.kind === "market_stand")
      );
    });
    expect(
      deliveryOnlyWithPickup,
      "a delivery-only-with-pickup producer must be seeded (seed_demo_business.py --refresh)",
    ).toBeTruthy();
    // Its map-visibility mechanism is the usable pickup coord itself.
    const usablePickups = (deliveryOnlyWithPickup!.locations || [])
      .filter(usableCoords)
      .filter((l) => l.kind === "pickup" || l.kind === "market_stand");
    expect(
      usablePickups.length,
      "delivery-only producer is on the map via >=1 usable pickup/market_stand pin",
    ).toBeGreaterThan(0);
  });
});
