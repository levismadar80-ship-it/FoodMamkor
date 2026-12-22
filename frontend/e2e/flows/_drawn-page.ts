import { test, type Page } from "@playwright/test";

/**
 * Module:   _drawn-page
 * Purpose:  tell a page the browser stopped drawing from a page that is
 *           wrong, and open it again. Headless Chromium sometimes stops
 *           delivering frames: scripts and timers run, but no
 *           requestAnimationFrame and no IntersectionObserver callback comes,
 *           so a list never asks for its next page and a frame wait never
 *           ends. Seen 22/12 in CI runs 51042518472 (spec 72) and 51047658837
 *           (specs 53 and 58), on Playwright 1.66 (Chromium 160).
 *           Not reproduced locally; the browser's own cause is not known.
 *           Other projects report the same (cocalc-ai #1776), with no fix.
 * Does NOT: hide a page that never draws (it fails by name after the last
 *           try), retry any other error, or notice a stop that comes later
 *           in a test that does not wait on frames.
 * Related:  _empty-hold.ts, flows/53, flows/58, flows/72 (the self-test).
 */

/** In the error of a page the browser stopped drawing. */
export const NO_FRAMES = "the browser stopped drawing this page";

/** No frame for this long is a dead page, not a slow runner. */
const DEAD_MS = 3000;

/** Puts `window.__drawnFrame` in the page: one frame, or an error by name. */
export async function installFrame(page: Page): Promise<void> {
  await page.evaluate(
    ([ms, message]) => {
      (window as unknown as { __drawnFrame: () => Promise<void> }).__drawnFrame = () =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(message)), ms);
          requestAnimationFrame(() => {
            clearTimeout(timer);
            resolve();
          });
        });
    },
    [DEAD_MS, NO_FRAMES] as const,
  );
}

/** Runs `read`, which opens its own page, again when that page got no frames. */
export async function onDrawnPage<T>(read: () => Promise<T>, tries = 3): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt >= tries || !String(error).includes(NO_FRAMES)) throw error;
      // On the report, so a green run still shows how often it happens.
      test.info().annotations.push({ type: "no-frames", description: `try ${attempt}: ${NO_FRAMES}` });
    }
  }
}

/** page.goto that ends on a page that draws: ten frames, or it is opened again. */
export async function openDrawn(page: Page, path: string): Promise<void> {
  await onDrawnPage(async () => {
    await page.goto(path);
    await installFrame(page);
    await page.evaluate(async () => {
      const frame = (window as unknown as { __drawnFrame: () => Promise<void> }).__drawnFrame;
      for (let f = 0; f < 10; f++) await frame();
    });
  });
}
