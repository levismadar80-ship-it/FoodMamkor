import { test, expect } from "./_cloudinary-stub";
import type { Page } from "@playwright/test";
import { readList } from "./_list-read";

// MEH-2408: wait for the page's final state, not its first one. The hidden
// streamed copy is outside the accessibility tree, so the role query finds
// the visible h1 only. Then the DOM must settle on exactly one h1: a second
// h1 that stays fails here.
async function expectOneVisibleH1(page: Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("h1")).toHaveCount(1);
}

// Cold Vercel preview: Leaflet is ssr:false so the dynamic chunk fetch + React
// mount can take 30-45s. These overrides apply only to this spec file.
test.describe.configure({ retries: 1 });

test.describe("Map", () => {
  test.use({ actionTimeout: 15_000 });

  test("map page loads and centers on Israel", async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto("/map");
    await page.waitForLoadState("domcontentloaded");
    // MEH-549: wait on `window.__MAP_CENTER__` (exposed by MapComponent.jsx:272
    // immediately after `L.map().setView()` returns) instead of
    // `.leaflet-container:visible`. Two MapPane instances mount (desktop
    // hidden lg:grid + mobile lg:hidden); `:visible` races on the cold
    // Vercel preview against which container resolves first. `__MAP_CENTER__`
    // is a single global flag set by whichever instance initialises first,
    // so it's race-free. Timeout kept at 45s for cold dynamic-chunk fetch
    // (~35s observed). Production /map verified working 2026-05-14
    // (HANDOFF.md:1019).
    await page.waitForFunction(
      () => (window as unknown as { __MAP_CENTER__?: [number, number] }).__MAP_CENTER__ !== undefined,
      { timeout: 45_000 }
    );
    // __MAP_CENTER__ is the initial camera, set before the line above returns;
    // nothing below reads tiles or markers, so the old 2 s wait is gone.

    const center = await page.evaluate(
      () => (window as unknown as { __MAP_CENTER__?: [number, number] }).__MAP_CENTER__
    );

    if (center) {
      // MEH-932: default center is the Israel producer band [32.28, 35.02] zoom 8
      // (was Jerusalem [31.7683, 35.2137]). Pin lat to the producer band so a
      // regression back to the southern Jerusalem center (lat ~31.77) fails here,
      // and assert lon stays within Israel (34–36).
      expect(center[0], "Map lat should be on the producer band (~32.4)").toBeGreaterThan(32);
      expect(center[0], "Map lat should be on the producer band (~32.4)").toBeLessThan(33);
      expect(center[1], "Map lon should be within Israel (34–36)").toBeGreaterThan(34);
      expect(center[1], "Map lon should be within Israel (34–36)").toBeLessThan(36);
    } else {
      // __MAP_CENTER__ not yet set — fall back to confirming map rendered.
      // :visible avoids ambiguous multi-element match (two containers in DOM).
      await expect(page.locator(".leaflet-container:visible")).toBeVisible();
    }
  });

  // ---------------------------------------------------------------------------
  // MEH-1414 — camera persistence (anti-pogo-sticking, NN/g). The camera the
  // visitor leaves the map at is saved to sessionStorage["map_view_state"] on
  // her own moveend (30-min TTL) and restored as the FIRST setView on the next
  // /map mount, so browser-back from a producer page lands on the same spot.
  // `window.__MAP_CENTER__` is the initial camera — default on a fresh visit,
  // the restored one when something was saved — which is what these read.
  // ---------------------------------------------------------------------------
  const MAP_VIEW_KEY = "map_view_state";
  const waitForMapCenter = async (page: import("@playwright/test").Page) => {
    await page.waitForFunction(
      () => (window as unknown as { __MAP_CENTER__?: [number, number] }).__MAP_CENTER__ !== undefined,
      { timeout: 45_000 },
    );
    return page.evaluate(
      () => (window as unknown as { __MAP_CENTER__: [number, number] }).__MAP_CENTER__,
    );
  };

  test("MEH-1414: a fresh saved camera is restored on the next /map visit", async ({ page }) => {
    test.setTimeout(90_000);
    // Seeded BEFORE navigation, in every document of this context — the same
    // shape MapComponent writes. Far from the MEH-932 default so a default
    // render cannot pass this by accident.
    await page.addInitScript(
      ([key, value]) => window.sessionStorage.setItem(key, value),
      [MAP_VIEW_KEY, JSON.stringify({ lat: 31.25, lng: 34.79, zoom: 12, ts: Date.now() })] as const,
    );
    await page.goto("/map");
    const center = await waitForMapCenter(page);
    expect(center[0]).toBeCloseTo(31.25, 2);
    expect(center[1]).toBeCloseTo(34.79, 2);
  });

  test("MEH-1414: a saved camera older than 30 minutes is ignored — default camera unchanged", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.addInitScript(
      ([key, value]) => window.sessionStorage.setItem(key, value),
      [
        MAP_VIEW_KEY,
        JSON.stringify({ lat: 31.25, lng: 34.79, zoom: 12, ts: Date.now() - 31 * 60 * 1000 }),
      ] as const,
    );
    await page.goto("/map");
    const center = await waitForMapCenter(page);
    // MEH-932 default band, same bounds the first test pins.
    expect(center[0]).toBeGreaterThan(32);
    expect(center[0]).toBeLessThan(33);
    expect(center[1]).toBeGreaterThan(34);
    expect(center[1]).toBeLessThan(36);
  });

  test("MEH-1414: a user pan writes the camera to sessionStorage; a fresh visit had written nothing", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/map");
    await waitForMapCenter(page);
    // Control — the programmatic initial setView must NOT count as a user move.
    expect(await page.evaluate((k) => window.sessionStorage.getItem(k), MAP_VIEW_KEY)).toBeNull();

    // LocationModal (z-[9000]) can open ~800ms after mount over the map —
    // dismiss it the way 07-gps-button.spec.ts does, so the drag lands on the map.
    const skipBtn = page.getByRole("button", { name: "דלגו לעכשיו" });
    try {
      await skipBtn.waitFor({ state: "visible", timeout: 2000 });
      await skipBtn.click();
      await skipBtn.waitFor({ state: "hidden", timeout: 2000 });
    } catch {
      // modal did not appear — proceed
    }

    const box = await page.locator(".leaflet-container:visible").boundingBox();
    if (!box) throw new Error("visible map container has no bounding box");
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 60, cy - 40, { steps: 8 });
    await page.mouse.move(cx - 120, cy - 80, { steps: 8 });
    await page.mouse.up();

    // Leaflet fires moveend after its inertia animation; poll rather than sleep.
    await expect
      .poll(async () => page.evaluate((k) => window.sessionStorage.getItem(k), MAP_VIEW_KEY), {
        timeout: 10_000,
      })
      .not.toBeNull();
    const saved = JSON.parse(
      (await page.evaluate((k) => window.sessionStorage.getItem(k), MAP_VIEW_KEY)) as string,
    );
    expect(typeof saved.lat).toBe("number");
    expect(typeof saved.lng).toBe("number");
    expect(typeof saved.zoom).toBe("number");
    // The drag moved the camera off the default; both coordinates must differ.
    expect(Math.abs(saved.lat - 32.28) + Math.abs(saved.lng - 35.02)).toBeGreaterThan(0.01);
  });

  test.describe("«חזרה למפה»", () => {
    // MEH-3809 / MEH-3856: a fresh load with ?from=map (a link opened in a new
    // tab) is guarded in full on both projects. The row is in the server HTML
    // and the inline flags script shows it before the first paint, so it no
    // longer pushes the gallery down on a phone.
    test("MEH-1414: producer page shows «חזרה למפה» only when reached with ?from=map", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      // ruach-hasadeh is the flagship demo business (seed_demo_business.py).
      await page.goto("/ruach-hasadeh?from=map");
      // MEH-3919: the row is in the server HTML (MEH-3856), so while the page
      // streams React can hold a hidden server copy next to its own for a
      // moment (the MEH-2323 shape). Read the one visible copy.
      const back = page.getByTestId("back-to-map").filter({ visible: true });
      await expect(back).toHaveCount(1);
      await expect(back).toBeVisible();
      await expect(back).toHaveAttribute("href", /\/map$/);
      // Sapir 22/12: a round arrow on the photo, named by its aria-label.
      await expect(back).toHaveAccessibleName(/חזרה למפה|Back to map/);

      // Control — the same page without the referrer renders NO back link (0-state).
      await page.goto("/ruach-hasadeh");
      await expectOneVisibleH1(page);
      await expect(page.getByTestId("back-to-map")).toHaveCount(0);
    });
  });

  // MEH-2408: a streamed page left the server copy in a hidden `S:n` div until
  // its reveal script (`$RV`) ran, while a context update could client-render
  // the same page first, so the DOM briefly held two `h1`s and a strict
  // `locator("h1")` threw. This test held `$RV` back 1.5s to keep that window
  // open. MEH-2109 removed the route loading.js files: the business page is
  // no longer behind a fallback, so its h1 is never in a hidden copy and the
  // window cannot open. The test now pins that (with `$RV` still held, so a
  // fallback that comes back is caught while it is open) and still checks the
  // page ends with exactly one visible h1.
  test("MEH-2408 · MEH-2109: the business page's h1 never sits in a hidden streamed copy", async ({ page }) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => {
      let real: ((...a: unknown[]) => void) | undefined;
      const w = window as unknown as { __rvHeldH1: boolean; __rvCalls: number };
      w.__rvHeldH1 = false;
      w.__rvCalls = 0;
      Object.defineProperty(window, "$RV", {
        configurable: true,
        get: () => real,
        set(fn: (...a: unknown[]) => void) {
          real = function (this: unknown, ...a: unknown[]) {
            w.__rvCalls += 1;
            setTimeout(() => {
              if (document.querySelector("[hidden] h1")) w.__rvHeldH1 = true;
              fn.apply(this, a);
            }, 1500);
          };
        },
      });
    });
    await page.goto("/ruach-hasadeh");
    await expectOneVisibleH1(page);
    // Let any reveal still held (1.5s) run and record before it is read.
    await expect
      .poll(() => page.evaluate(() => document.querySelectorAll("[hidden] h1").length), { timeout: 5_000 })
      .toBe(0);
    const held = await page.evaluate(() => (window as unknown as { __rvHeldH1: boolean }).__rvHeldH1);
    expect(held, "the business page's h1 sat in a hidden streamed copy: a Suspense fallback is above the page again (MEH-2109)").toBe(false);
  });

  // ── MEH-2170 — the five diet toggles are gated on /map from the mount
  // catalog (option ב׳). Data-independent: the expected set is derived from
  // the same API the app snapshots, so the test is right on today's staging
  // (0·0·1·0·0 → all five absent) AND after Sapir seeds (counts rise → chips
  // return). The second half is the card's mandatory assertion: after a
  // toggle the offered set is IDENTICAL — the feed reloads filtered, the
  // snapshot does not, and a gate reading the feed would drift here.
  test("MEH-2170: a diet toggle is offered iff ≥ DIET_CHIP_MIN mount businesses carry it, and the set survives a toggle", async ({
    page,
  }) => {
    const DIET_CHIP_MIN = 5; // lib/producer-filters.js:80 — pinned, not imported (spec stays free of app modules)
    // As lib/producer-filters.js GATED_AXIS_PREDICATES counts: a «הכל טבעוני»
    // declaration is on the vegan and the vegetarian switch too (MEH-4237, MEH-4459).
    type Row = Record<string, unknown>;
    const CARRIES: Record<string, (p: Row) => boolean> = {
      vegan: (p) => !!p.has_vegan_products || p.vegan_scope === "all",
      vegetarian: (p) => !!p.has_vegetarian_products || p.vegetarian_scope === "all" || p.vegan_scope === "all",
      gluten_free: (p) => !!p.has_gluten_free_products,
      lactose_free: (p) => !!p.has_lactose_free_products,
      no_added_sugar: (p) => !!p.has_no_added_sugar_products,
    };
    // The SAME request the app's mount fetch issues (useProducersFeed.js —
    // api.get("/producers", { params: {} })): no explicit limit, so both sides
    // land on the backend default (producers.py: `limit: int = Query(100, …)`)
    // and the counts below are computed over exactly the snapshot's rows.
    const res = await readList(page.request, "/api/producers");
    expect(res.ok(), "control: the mount catalog request the app makes must answer").toBe(true);
    const feed = (await res.json()) as Array<Record<string, unknown>>;
    expect(feed.length, "control: an empty catalog would make every 'absent' below vacuous").toBeGreaterThan(0);
    const expected: Record<string, boolean> = {};
    for (const [key, carries] of Object.entries(CARRIES)) {
      expected[key] = feed.filter((p) => p && carries(p)).length >= DIET_CHIP_MIN;
    }

    // The snapshot is set from the mount fetch's RESPONSE, not from map init —
    // __MAP_CENTER__ lands earlier (Leaflet setView) and would let the sheet
    // open on a still-null snapshot, which offers every chip. Arm the wait
    // before navigating so a fast response cannot slip past it.
    const mountFeed = page.waitForResponse(
      (r) => r.request().method() === "GET" && /\/api\/producers(\?|$)/.test(r.url()),
    );
    await page.goto("/map");
    await expect(page.locator(".leaflet-container:visible")).toBeVisible();
    expect((await mountFeed).ok(), "the mount catalog fetch must succeed for the snapshot to exist").toBe(true);
    await expect
      .poll(() => page.evaluate(() => Array.isArray((window as unknown as { __MAP_CENTER__?: unknown }).__MAP_CENTER__)))
      .toBe(true);
    const skip = page.getByRole("button", { name: "דלגו לעכשיו" });
    if (await skip.count()) await skip.first().click().catch(() => {});

    // `.filter({ visible: true })` on both: the desktop page carries a second,
    // a11y-hidden copy of the opener (measured on staging — the role snapshot
    // lists one "סינון" button while the CSS locator resolves two), and a
    // bare locator is a strict-mode violation there.
    const openSheet = page.locator('button[aria-controls="filter-sheet-panel"]').filter({ visible: true });
    await openSheet.click();
    const panel = page.locator("#filter-sheet-panel").filter({ visible: true });
    await expect(panel).toBeVisible();
    // A non-diet chip is the control that the sheet rendered its chips at all.
    await expect(panel.getByTestId("chip-kosher")).toBeAttached();

    const readSet = async () => {
      const out: Record<string, number> = {};
      for (const key of Object.keys(CARRIES)) out[key] = await panel.getByTestId(`chip-${key}`).count();
      return out;
    };
    const before = await readSet();
    for (const [key, shouldShow] of Object.entries(expected)) {
      expect(before[key], `chip-${key}: catalog says ${shouldShow ? "≥" : "<"} ${DIET_CHIP_MIN}`).toBe(shouldShow ? 1 : 0);
    }

    // Toggle a non-diet axis: the feed reloads with ?kosher=true, the snapshot
    // must not move, so the offered diet set is byte-identical.
    await panel.getByTestId("chip-kosher").click();
    await expect(panel.getByTestId("chip-kosher")).toHaveAttribute("aria-checked", "true");
    const after = await readSet();
    expect(after, "the offered diet set changed after a toggle — the gate is reading the feed, not the snapshot").toEqual(before);
  });

  // The filtered list answers over the network, often more than 500 ms after
  // the tap, so the browser counts every row that moves as a layout shift (seen
  // on staging and in PR 8232's run as a flake: CLS 0.236). A new answer is a
  // new list, so no old row slides to a new place. The load guard measures it.
  test("a slow answer to a filter replaces the list, its rows do not slide", async ({ page }) => {
    // Not the window's own «כמה נשארו» question, which asks with a limit.
    const filteredList = /\/api\/producers\?(?!.*limit=).*kosher/;
    await page.route(filteredList, async (route) => {
      const answer = await route.fetch();
      await page.waitForTimeout(900); // the slow answer itself, not a wait for the page
      await route.fulfill({ response: answer });
    });
    await page.goto("/map");
    const cards = page.locator('[id^="card-"]').filter({ visible: true });
    await expect(cards.first()).toBeVisible();
    await page.locator('button[aria-controls="filter-sheet-panel"]').filter({ visible: true }).click();
    const panel = page.locator("#filter-sheet-panel").filter({ visible: true });
    const answered = page.waitForResponse((r) => filteredList.test(r.url()));
    await panel.getByTestId("chip-kosher").click();
    const rows = (await (await answered).json()) as Array<{ id: string }>;
    expect(rows.length, "control: the filter must leave something to draw").toBeGreaterThan(0);
    await page.unrouteAll({ behavior: "wait" });
    await expect.poll(() => cards.count()).toBeLessThanOrEqual(rows.length);
    await expect(page.locator(`[id="card-${rows[0].id}"]`).filter({ visible: true })).toBeVisible();
  });
});
