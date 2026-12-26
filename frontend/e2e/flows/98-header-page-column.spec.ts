/**
 * Module:   98-header-page-column
 * Purpose:  On a desktop the logo and the account button stand on the edges of
 *           the page's content, on every list page (Sapir 26/12: «למה זה לא
 *           אחיד עם הכותרת למעלה, כמו בפלאפון»).
 * Why here: The header and each page set their own width in their own file, so
 *           only a painted page shows whether they meet. At 1440 the logo stood
 *           48px outside /producers and 176px outside /events.
 * Does NOT: check reading pages (/about, /join, /terms) and the organizer
 *           page, narrow on purpose; /map, which fills the screen and has no
 *           column; or the detail pages, which need a live record.
 * Control:  both widths are wider than the 1280px column; at or below it the
 *           edges meet at the screen's own gutter whatever the header does.
 *           Run on the code before the fix: all ten failed.
 * History:  MEH-4821 (creation).
 */
import { test, expect } from "./_cloudinary-stub";

const LIST_PAGES = ["/producers", "/categories", "/events", "/experiences", "/group-buys"];

for (const width of [1440, 1920]) {
  for (const path of LIST_PAGES) {
    test(`${path} at ${width}: the header and the page share one column`, async ({ page, isMobile }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- gated on the Playwright project, which the product cannot move
      test.skip(isMobile, "a desktop width");
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      const heading = page.locator("main h1").first();
      await expect(heading).toBeVisible();
      const edges = () => page.evaluate(() => {
        const nav = document.querySelector("header nav");
        const h1 = document.querySelector("main h1");
        if (!nav || !h1) return null;
        const boxes = [...nav.children].map((el) => el.getBoundingClientRect()).filter((box) => box.width > 0);
        const text = document.createRange();
        text.selectNodeContents(h1);
        const screen = document.documentElement.clientWidth;
        const right = Math.max(...boxes.map((box) => box.right));
        const left = Math.min(...boxes.map((box) => box.left));
        return { heading: Math.round(right - text.getBoundingClientRect().right), sides: Math.round(screen - right - left) };
      });
      await expect.poll(edges).toEqual({ heading: 0, sides: 0 });
    });
  }
}
