import { test, expect, type Page, type Route } from "./_cloudinary-stub";

/**
 * MEH-3944 — on a phone, the top of the business page is the same before and
 * after React takes over: the gallery does not move.
 *
 * History: a «→ חזרה» row used to be added by hydration above the gallery
 * (CLS 0.154 on /kaveret-or-habosmat at 375px), then moved into the server
 * HTML. Since 15/12 (Sapir, MEH-3080) no page draws that button at all, so
 * this spec now holds two things: the button is in neither the server HTML
 * nor the hydrated page, and «חזרה למפה» (an arrival from the map) is in
 * place from the first paint. It holds every JS chunk, so the page stays as
 * the server sent it, reads the gallery, then lets React in and reads again.
 */

const SLUG = "/kaveret-or-habosmat";
// JS only: the CSS chunks are render-blocking, and the pre-paint rule lives
// in them.
const CHUNKS = /\/_next\/static\/chunks\/.+\.js(?:\?|$)/;

/** Holds every JS chunk until `release()` — the page stays pre-hydration. */
async function holdChunks(page: Page) {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const handler = async (route: Route) => {
    await gate;
    await route.continue();
  };
  await page.route(CHUNKS, handler);
  return async () => {
    open();
    await page.unroute(CHUNKS, handler);
  };
}

const galleryY = (page: Page) =>
  page.locator("#section-images").evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));

/** React has read the URL: the server mark on the map row is gone. */
const hydrated = (page: Page) =>
  expect
    .poll(() => page.locator("[data-from-map-only]").count(), {
      message: "after hydration ProducerDetail drops its pre-paint mark",
      timeout: 20_000,
    })
    .toBe(0);

test.describe("MEH-3944 the business page top is in the first paint, not added by hydration", () => {
  test.beforeEach(({}, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- the shift this guards was measured on the phone layout only; gated on the project name, which the product cannot move
    test.skip(testInfo.project.name !== "mobile", "phone only");
  });

  test("a page of the site behind: no «→ חזרה» button, and the gallery stays put", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "domcontentloaded" });
    const release = await holdChunks(page);
    // "commit": a held script may also hold DOMContentLoaded.
    await page.goto(SLUG, { waitUntil: "commit" });

    await expect(page.locator("#section-images")).toBeVisible();
    await expect(page.getByTestId("history-back"), "pre-hydration: no back button in the server HTML").toHaveCount(0);
    const before = await galleryY(page);

    await release();
    await hydrated(page);
    await expect(page.getByTestId("history-back"), "after hydration: still no back button").toHaveCount(0);
    expect(await galleryY(page), "the gallery must not move when React takes over").toBe(before);
  });

  test("?from=map with a page behind: «חזרה למפה» before React, and the gallery stays put", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "domcontentloaded" });
    const release = await holdChunks(page);
    await page.goto(`${SLUG}?from=map`, { waitUntil: "commit" });

    const toMap = page.getByTestId("back-to-map").filter({ visible: true });
    await expect(page.locator("#section-images")).toBeVisible();
    await expect(toMap, "pre-hydration: the map link is shown by the inline flag").toHaveCount(1);
    await expect(page.getByTestId("history-back")).toHaveCount(0);
    const before = await galleryY(page);

    await release();
    await hydrated(page);
    await expect(toMap).toHaveCount(1);
    expect(await galleryY(page)).toBe(before);
  });
});
