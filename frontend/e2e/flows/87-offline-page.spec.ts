/**
 * MEH-4793: a page opened with no network shows our page, not the browser's
 * error, and the address she asked for loads by itself once the network is back
 * (MEH-4467), with nobody pressing «נסו שוב».
 */
import { test, expect } from "@playwright/test";

test.use({ serviceWorkers: "allow" });
// Playwright's serviceWorkers option is Chromium-only (playwright.dev/docs/service-workers).
// eslint-disable-next-line playwright/no-skipped-test -- gated on the browser engine, which the product cannot move
test.skip(({ browserName }) => browserName !== "chromium", "service workers are driven in Chromium only");

for (const [locale, start, target, title, retry] of [
  ["he", "/about", "/map#t=key", "אין חיבור לאינטרנט", "נסו שוב"],
  ["en", "/en/about", "/en/map", "No internet connection", "Try again"],
] as const) {
  test(`no network: the offline page, then the page itself (${locale})`, async ({ page, context }) => {
    await page.goto(start);
    // Ready = active: the worker answers page loads from the next one on.
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });

    await context.setOffline(true);
    await page.goto(target);
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

    await expect(page.getByRole("link", { name: retry })).toBeVisible();

    await context.setOffline(false);
    await expect(page.getByRole("heading", { name: title })).toHaveCount(0);
    // The part after # stays: a guest's order link keeps its key there.
    await expect(page).toHaveURL(new RegExp(`${target}$`));
    await expect(page.locator("#main-content")).toBeVisible();
  });
}
