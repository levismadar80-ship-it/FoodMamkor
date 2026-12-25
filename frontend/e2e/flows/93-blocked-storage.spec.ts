import { test, expect } from "./_cloudinary-stub";

/**
 * MEH-4467 — a browser that blocks site data still opens the site.
 *
 * With «block all cookies and site data» on, Chrome throws on the bare read of
 * `window.localStorage`. The sign-in check reads it on every page, so until
 * lib/storage-fallback.js every page of the site was the error screen
 * (measured on staging 24/12/2026: 8 pages of 8). The unit test covers the
 * stand-in; this covers that it is in place before the app reads storage.
 */

const PAGES = ["/", "/producers", "/login", "/register/producer"];

for (const path of PAGES) {
  test(`${path} opens when the browser blocks site data`, async ({ page }) => {
    await page.addInitScript(() => {
      for (const name of ["localStorage", "sessionStorage"]) {
        Object.defineProperty(window, name, {
          configurable: true, // as in Chrome with the setting on
          get() {
            // The first read that reached the real, blocked one.
            document.documentElement.setAttribute("data-storage-read", "blocked");
            throw new DOMException("Access is denied for this document.", "SecurityError");
          },
        });
      }
    });
    await page.goto(path);

    // Hydrated: the stand-in answers, so the browser entry has run.
    await expect.poll(() => page.evaluate(() => {
      try {
        return window.localStorage.getItem("no-such-key") === null;
      } catch {
        return false;
      }
    })).toBe(true);
    // The control: the block was in place before the stand-in replaced it.
    await expect(page.locator("html")).toHaveAttribute("data-storage-read", "blocked");

    // The page itself, not the error screen («משהו השתבש. נסו שוב»).
    await expect(page.locator("main h1").first()).toBeVisible();
    await expect(page.getByText("משהו השתבש")).toHaveCount(0);
  });
}
