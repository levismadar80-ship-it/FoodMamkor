import { test, expect, type Page, type Route } from "./_cloudinary-stub";

// Mobile detail pages should leave room for content, not an extra Back row.
// Keep the dedicated return-to-map action and guard pre-hydration geometry.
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

test.describe("detail page before and after hydration", () => {
  test.beforeEach(({}, testInfo) => {
    // eslint-disable-next-line playwright/no-skipped-test -- mobile layout guard
    test.skip(testInfo.project.name !== "mobile", "mobile layout guard");
  });

  test("a page of the site behind: no generic row paints and the gallery stays put", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "domcontentloaded" });
    const release = await holdChunks(page);
    // A full load with a page of ours behind it (a reload, a plain link) —
    // the case a client-side navigation never shows.
    // "commit": a held script may also hold DOMContentLoaded.
    await page.goto(SLUG, { waitUntil: "commit" });

    const back = page.getByTestId("history-back");
    await expect(back).toHaveCount(0);
    await expect(page.locator("#section-images")).toBeVisible();
    const before = await galleryY(page);

    await release();
    await page.waitForLoadState("load");
    await expect(back).toHaveCount(0);
    expect(await galleryY(page), "the gallery must not move when React takes over").toBe(before);
  });

  test("control — landed from outside: no row before or after React, gallery stays put", async ({ page }) => {
    const release = await holdChunks(page);
    // "commit": a held script may also hold DOMContentLoaded.
    await page.goto(SLUG, { waitUntil: "commit" });

    const back = page.getByTestId("history-back");
    // In the server HTML, and hidden by the pre-paint rule: this is the cell
    // that proves the CSS hides it, not just that nothing rendered.
    await expect(back).toHaveCount(0);
    await expect(page.locator("#section-images")).toBeVisible();
    await expect(back).toBeHidden();
    const before = await galleryY(page);

    await release();
    await page.waitForLoadState("load");
    await expect(back).toHaveCount(0);
    expect(await galleryY(page)).toBe(before);
  });

  test("?from=map with a page behind: only «חזרה למפה» before React, and the gallery stays put", async ({ page }) => {
    await page.goto("/producers", { waitUntil: "domcontentloaded" });
    const release = await holdChunks(page);
    await page.goto(`${SLUG}?from=map`, { waitUntil: "commit" });

    const back = page.getByTestId("history-back");
    const toMap = page.getByTestId("back-to-map").filter({ visible: true });
    await expect(page.locator("#section-images")).toBeVisible();
    // Both are in the server HTML; the map link takes the row (MEH-3019).
    await expect(back).toHaveCount(0);
    await expect(back, "pre-hydration: «→ חזרה» is hidden beside «חזרה למפה»").toBeHidden();
    await expect(toMap).toHaveCount(1);
    const before = await galleryY(page);

    await release();
    await page.waitForLoadState("load");
    await expect(back).toHaveCount(0);
    await expect(toMap).toHaveCount(1);
    expect(await galleryY(page)).toBe(before);
  });
});
