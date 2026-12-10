import { test, expect } from "./_cloudinary-stub";
import { pickProducer, openDetail, watchPageErrors } from "./_producer-fixture";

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
 * How:      the JS chunk that carries Leaflet is held 3 s, the page is
 *           scrolled so the fine print is on screen before it arrives, and the
 *           fine print's top is read before and after the map mounts, with
 *           scroll anchoring off (it would hide a shift above the reader). Holding
 *           the chunk makes the late arrival happen on every run instead of on
 *           a slow runner only.
 * Does NOT: run on WebKit's layout-shift API (it has none); the position check
 *           below runs on every project.
 * Shown failing: on staging before MEH-4452 the fine print moved 369 → 737,
 *           and with the map fixed alone the footer still moved (load guard
 *           CLS 0.172 desktop / 0.353 mobile, /ariel-power) (PR body).
 * History:  MEH-4452 (creation). 10/12: measured with scroll anchoring off and
 *           unrounded, after the 1px footer flake of run 48408439405 (four
 *           parts above the fine print moved the page after the paint; the
 *           anchoring hid them, and its rounding left the 1px).
 */

const CHUNK_HOLD_MS = 3_000;
const FINE_PRINT = '[data-testid="producer-fine-print"]';

const hasMap = {
  label: "has a usable lat/lng (the business page shows the location map)",
  matches: (p: { lat?: number | null; lng?: number | null }) => p.lat != null && p.lng != null,
};

test("the business page's late parts fill reserved boxes: the fine print and the footer do not move", async ({ page }) => {
  const pageErrors = watchPageErrors(page);
  const producer = await pickProducer(page.request, hasMap);

  let held = 0;
  await page.route("**/_next/static/chunks/**", async (route) => {
    const res = await route.fetch();
    const body = await res.text();
    // "leaflet-container" is the class Leaflet itself adds; only its chunk has it.
    if (body.includes("leaflet-container")) {
      held += 1;
      await new Promise((r) => setTimeout(r, CHUNK_HOLD_MS));
    }
    await route.fulfill({ response: res, body });
  });

  // The live Google rating (a business with a mapped place) fills the slot the
  // header holds for it, as on production with the server key. The E2E
  // backend has no key and answers 204, which closes the slot by design
  // (GoogleRatingLine.jsx «Does NOT»): a 44px jump that has nothing to do with
  // the parts this spec is about, on whichever seed maps a place.
  await page.route("**/producers/*/google-rating", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ rating: 4.6, user_rating_count: 120, google_maps_uri: "https://maps.google.com/?cid=1" }),
    }),
  );
  // Chromium's scroll anchoring moves the scroll position to cancel a shift
  // above the reader, so a late part ABOVE the fine print (the rating bars,
  // the next delivery date) read as "nothing moved", except for the
  // sub-pixel the integer scroll correction can leave, which rounding turned
  // into a 1px footer move on some seeds (run 48408439405). Browsers without
  // scroll anchoring correct nothing, so the check measures without it. On
  // both elements: Chromium also reads the page scroller's setting from
  // <body> (with <html> alone the scroll still jumped 71px, measured 10/12).
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      document.documentElement.style.setProperty("overflow-anchor", "none");
      document.body.style.setProperty("overflow-anchor", "none");
    });
  });
  await openDetail(page, producer, pageErrors);
  const finePrint = page.locator(FINE_PRINT);
  await finePrint.scrollIntoViewIfNeeded();
  await finePrint.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const tops = () =>
    page.evaluate((sel) => ({
      // Unrounded: a sub-pixel move must not round into (or out of) a pixel.
      finePrint: document.querySelector(sel)!.getBoundingClientRect().top,
      footer: document.querySelector("footer")!.getBoundingClientRect().top,
      scrollY: window.scrollY,
      // The band below the fine print: present from the first frame or never.
      band: document.querySelectorAll('[data-testid="other-businesses"]').length,
    }), FINE_PRINT);
  // The map must still be on its way when `before` is read, or the run proves
  // nothing; and what holds its place must be the placeholder.
  await expect(page.locator('[data-testid="minimap-placeholder"]'), "no placeholder holds the map's place").toBeAttached();
  await expect(page.locator(".leaflet-container"), "the map arrived before `before` was read").toHaveCount(0);
  const before = await tops();

  await expect(page.locator(".leaflet-container").first(), "the map never mounted").toBeAttached({ timeout: 20_000 });
  // Two frames after the mount, so the layout the map caused is the one read.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  // Wait out the rest of the page's own reads too (the similar / nearby band
  // below the fine print used to arrive after them and push the footer).
  await page.waitForLoadState("load");
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const after = await tops();

  expect(held, "the Leaflet chunk was never held — this run did not test a late map").toBeGreaterThan(0);
  expect(after.scrollY, "the scroll position moved: scroll anchoring is not off, the run measures nothing").toBe(before.scrollY);
  expect(after.finePrint, `something that arrived after the paint moved the fine print ${after.finePrint - before.finePrint}px`).toBe(before.finePrint);
  expect(after.band, "the «other businesses» band arrived after the paint").toBe(before.band);
  expect(after.footer, `something that arrived after the paint moved the footer ${after.footer - before.footer}px`).toBe(before.footer);
});
