import { test, expect, freshContext } from "./_cloudinary-stub";

/**
 * A context opened by a spec itself (freshContext) gets the same image stub as
 * the `page` fixture.
 *
 * WHY. 69-viewport-parity opened its own contexts with browser.newContext, so
 * none of the stub's routes applied: the home page's hero photo came from the
 * real img.mehamakor.co.il, and page.goto("/") waits for the `load` event,
 * which waits for that photo. On staging run 49671511906 the goto timed out at
 * 30 s once and passed on retry; every other `/` load in the same run, through
 * the stubbed `page`, took about a second.
 *
 * HOW. No app server: the page is set from a string. Each image host the stub
 * covers is drawn once; the stub answers with a 1×1 PNG, so every one of them
 * must report a natural width of 1. Without the stub they come from the
 * network: a real photo (wider than 1), or nothing at all (0).
 * Control: a 3×3 data: image, which no route touches, reports 3, so a dead
 * width reading cannot pass as «stubbed».
 */

const THREE_BY_THREE =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAADCAYAAABWKLW/AAAADElEQVR4nGNgIAoAAAAnAAHKRxGqAAAAAElFTkSuQmCC";

const STUBBED = {
  // The hero photo the home page preloads (lib/home-hero-image.js, R2 copy).
  r2: "https://img.mehamakor.co.il/16x9/w1920/v1781214583/home/hero-produce.jpg",
  cloudinary: "https://res.cloudinary.com/dfzpscjks/image/upload/v1781214583/home/hero-produce.jpg",
  nextImage: `http://localhost:3000/_next/image?url=${encodeURIComponent(
    "https://img.mehamakor.co.il/16x9/w1200/v1781214583/home/hero-produce.jpg",
  )}&w=1200&q=75`,
};

// E2E_CLOUDINARY_STUB=0 is the unstubbed baseline arm (flows/_cloudinary-stub.ts):
// the stub is off on purpose there, so this spec has nothing to measure.
const STUB_OFF = process.env.E2E_CLOUDINARY_STUB === "0";

test.describe("freshContext stubs the image hosts", () => {
  // eslint-disable-next-line playwright/no-skipped-test -- gated on the E2E_CLOUDINARY_STUB env var (the unstubbed baseline arm), which the product cannot move
  test.skip(STUB_OFF, "E2E_CLOUDINARY_STUB=0 runs the unstubbed baseline arm; this spec asserts the stub");

  test.beforeEach(({ browserName: _ }, info) => {
    // eslint-disable-next-line playwright/no-skipped-test -- gated on the project name, which the product cannot move
    test.skip(info.project.name !== "desktop", "opens its own context; one project is enough");
  });

  test("every covered image host answers with the 1×1 placeholder", async ({ browser }) => {
    const ctx = await freshContext(browser, { viewport: { width: 1280, height: 800 } });
    try {
      const page = await ctx.newPage();
      const imgs = Object.entries({ control: THREE_BY_THREE, ...STUBBED })
        .map(([id, src]) => `<img id="${id}" src="${src.replace(/&/g, "&amp;")}">`)
        .join("");
      await page.setContent(`<!doctype html><html><body>${imgs}</body></html>`, { timeout: 10_000 });
      const widths = await page.evaluate(() =>
        Object.fromEntries([...document.images].map((img) => [img.id, img.naturalWidth])),
      );
      expect(widths.control, "control: an unstubbed data: image keeps its own width").toBe(3);
      for (const id of Object.keys(STUBBED)) {
        expect(widths[id], `${id}: must come from the stub (1×1), not the network`).toBe(1);
      }
    } finally {
      await ctx.close();
    }
  });
});
