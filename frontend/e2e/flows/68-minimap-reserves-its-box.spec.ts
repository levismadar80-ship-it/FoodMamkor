import { test, expect } from "./_cloudinary-stub";
import { pickProducer, assertDetailRendered, detailPath, watchPageErrors } from "./_producer-fixture";

/**
 * Spec:     68-minimap-reserves-its-box
 * Purpose:  MEH-4452 — a business page whose map arrives late moves nothing
 *           below it. The map (Leaflet) loads in the browser only; until
 *           MiniMapLazy it had no box in the server HTML, so its arrival pushed
 *           the fine print and the footer down 368px while the visitor was
 *           reading them (CLS 0.111 on /golden-rescue, run 48082549889, spec 58
 *           flaky first try). The «בתי עסק דומים» band below the fine print was
 *           read in the browser too and pushed the footer the same way; it is
 *           now read on the server with the page (get-other-businesses.js).
 * Touches:  the REAL backend through the `/api` proxy (the feed + one
 *           business page). Read-only.
 * How:      the JS chunk that carries Leaflet is held behind a gate that the
 *           test opens itself, only after it has read the fine print's and the
 *           footer's top with the page scrolled to them. So the map is late on
 *           every run, by exactly as long as the test needs, with no clock.
 *           Only a script is held: the global stylesheet also contains the
 *           text "leaflet-container", and holding it (the first version, a
 *           3 s timer on every chunk that matched) blocked the whole page's
 *           paint. Under CPU load the timer ran out before `before` was read
 *           (4 of 40 local runs at 12 workers lost the placeholder), and the
 *           first CI flake read a 1px footer move (run 48186651243).
 * Does NOT: run on WebKit's layout-shift API (it has none); the position check
 *           below runs on every project.
 * Shown failing: on staging before MEH-4452 the fine print moved 369 → 737,
 *           and with the map fixed alone the footer still moved (load guard
 *           CLS 0.172 desktop / 0.353 mobile, /ariel-power) (PR body).
 * History:  MEH-4452 (creation). The gate replaces the 3 s timer (run 48186651243 flaked).
 */

const FINE_PRINT = '[data-testid="producer-fine-print"]';

const hasMap = {
  label: "has a usable lat/lng (the business page shows the location map)",
  matches: (p: { lat?: number | null; lng?: number | null }) => p.lat != null && p.lng != null,
};

test("the business page's late parts fill reserved boxes: the fine print and the footer do not move", async ({ page }) => {
  const pageErrors = watchPageErrors(page);
  const producer = await pickProducer(page.request, hasMap);

  let held = 0;
  let releaseMap!: () => void;
  const mapGate = new Promise<void>((resolve) => { releaseMap = resolve; });
  await page.route("**/_next/static/chunks/**", async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    // "leaflet-container" is the class Leaflet itself adds. Scripts only: the
    // global stylesheet carries the same text, and holding it holds the paint.
    if (route.request().resourceType() === "script" && body.includes("leaflet-container")) {
      held += 1;
      await mapGate;
    }
    await route.fulfill({ response: res, body });
  });

  // Not openDetail: its goto waits for `load`, and `load` waits for the held
  // chunk when the page asks for it early. "commit" + the page's own render
  // check, then the request for the chunk proves the page hydrated and the
  // map is on its way.
  const tops = () =>
    page.evaluate((sel) => ({
      finePrint: Math.round(document.querySelector(sel)!.getBoundingClientRect().top),
      footer: Math.round(document.querySelector("footer")!.getBoundingClientRect().top),
      // The band below the fine print: present from the first frame or never.
      band: document.querySelectorAll('[data-testid="other-businesses"]').length,
    }), FINE_PRINT);
  // The gate opens in `finally`, so a failure before `before` never leaves
  // the route handler parked.
  let before: { finePrint: number; footer: number; band: number };
  try {
    const path = detailPath(producer);
    const res = await page.goto(path, { waitUntil: "commit" });
    await assertDetailRendered(page, producer, path, pageErrors, res?.status());
    // MiniMapLazy is `ssr: false`, so the chunk is asked for only after the page
    // hydrated: a request means the client render is done and the map is late.
    await expect.poll(() => held, { message: "the page never asked for the Leaflet chunk", timeout: 20_000 }).toBeGreaterThan(0);
    const finePrint = page.locator(FINE_PRINT);
    await finePrint.scrollIntoViewIfNeeded();
    await finePrint.evaluate((el) => el.scrollIntoView({ block: "center" }));
    // The map must still be on its way when `before` is read, or the run proves
    // nothing; and what holds its place must be the placeholder.
    await expect(page.locator('[data-testid="minimap-placeholder"]'), "no placeholder holds the map's place").toBeAttached();
    await expect(page.locator(".leaflet-container"), "the map arrived before `before` was read").toHaveCount(0);
    before = await tops();
  } finally {
    releaseMap();
  }

  await expect(page.locator(".leaflet-container").first(), "the map never mounted").toBeAttached({ timeout: 20_000 });
  // Two frames after the mount, so the layout the map caused is the one read.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // Wait out the rest of the page's own reads too (the similar / nearby band
  // below the fine print used to arrive after them and push the footer).
  await page.waitForLoadState("load");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await tops();

  expect(after.finePrint, `the map's arrival moved the fine print ${after.finePrint - before.finePrint}px`).toBe(before.finePrint);
  expect(after.band, "the «other businesses» band arrived after the paint").toBe(before.band);
  expect(after.footer, `something that arrived after the paint moved the footer ${after.footer - before.footer}px`).toBe(before.footer);
});
