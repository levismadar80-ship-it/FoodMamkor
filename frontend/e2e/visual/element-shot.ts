import { expect, type Locator } from "@playwright/test";

/**
 * MEH-4605 (13/12): every ELEMENT screenshot in the visual suite goes through
 * here, never `expect(locator).toHaveScreenshot` directly.
 *
 * Why: Playwright clips an element shot from floor(top) to ceil(bottom). When
 * the element sits on a fraction of a pixel, which depends on whatever live
 * rows render above it, the shot is one pixel taller on one runner than on the
 * other ("Expected an image 1280px by 1229px, received 1280px by 1230px",
 * home-whats-on, 12/12 and 13/12). A size mismatch fails before the pixel
 * tolerance is even read, so every open PR went red on the same frame.
 *
 * The fix is for the whole class, not one frame: move the element onto a
 * whole CSS pixel before the shot. `translate` leaves the layout around it and
 * its own `position`/`transform` alone, and a whole CSS pixel is a whole device
 * pixel at every DPR, so this holds on the phone projects too.
 *
 * MEH-4467 (29/12): the shot's own stylesheet goes on the page BEFORE the
 * measuring. Playwright adds it only for the shot, and what it hides (the
 * holiday section, by the date and the data) sits above the element, so the
 * element left the whole pixel it had just been moved to: 1292px on a PR's
 * seeded backend, 1291px on staging.
 * __tests__/VisualElementShotGuard.test.js fails on any direct element shot.
 */
async function snapToWholePixel(el: Locator): Promise<void> {
  await el.evaluate((node) => {
    const h = node as HTMLElement;
    const top = h.getBoundingClientRect().top + window.scrollY;
    const off = Math.ceil(top - 0.001) - top;
    if (off > 0.001) h.style.translate = `0 ${off}px`;
  });
}

export async function expectElementShot(
  el: Locator,
  name: string,
  opts?: { stylePath?: string | string[]; maxDiffPixelRatio?: number; maxDiffPixels?: number; threshold?: number; animations?: "disabled" | "allow"; mask?: Locator[] },
): Promise<void> {
  for (const path of [opts?.stylePath ?? []].flat()) await el.page().addStyleTag({ path });
  await snapToWholePixel(el);
  await expect(el).toHaveScreenshot(name, opts);
}
